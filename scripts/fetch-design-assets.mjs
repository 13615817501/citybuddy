#!/usr/bin/env node
/**
 * 从 Stitch 拉取设计稿（截图 + HTML）到 docs/design/。
 *
 * 设计稿是**跨端资产**：C 端（uni-app）与 B 端（Next.js）共用同一套设计系统，
 * 因此放在 docs/ 下而不是任一 app 目录内；同时不会被 lint / typecheck 扫到。
 *
 * 用法：
 *   STITCH_API_KEY=<key> node scripts/fetch-design-assets.mjs
 *   （key 也可放在根 .env 的 STITCH_API_KEY）
 *
 * 凭证只从环境变量读取 —— 绝不写进仓库。
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const PROJECT_ID = process.env.STITCH_PROJECT_ID ?? '10285541205576154339';
const OUT_DIR = resolve(process.cwd(), 'docs', 'design');

// ---------------------------------------------------------------- 凭证

function loadApiKey() {
  if (process.env.STITCH_API_KEY) return process.env.STITCH_API_KEY;

  // 根 .env 兜底（本地开发便利，不入库）
  const envPath = join(process.cwd(), '.env');
  if (existsSync(envPath)) {
    const match = readFileSync(envPath, 'utf8').match(/^STITCH_API_KEY\s*=\s*(.+)$/m);
    if (match) return match[1].trim().replace(/^["']|["']$/g, '');
  }

  console.error('缺少 STITCH_API_KEY —— 请设置环境变量或写入根 .env');
  process.exit(1);
}

const API_KEY = loadApiKey();

/** Stitch 的鉴权通过 URL 上的 ?key= 传递（不是 header） */
function withKey(url) {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}key=${encodeURIComponent(API_KEY)}`;
}

async function stitchGet(url) {
  const res = await fetch(withKey(url));
  if (!res.ok) {
    throw new Error(`GET ${url} -> ${res.status} ${res.statusText}`);
  }
  return res;
}

/**
 * 下载一个文件。
 *
 * 接口返回两种形态（易踩坑）：
 *   - 截图：JSON 信封 { imageMetadata, dataString }，dataString 是 **base64**
 *   - HTML：JSON 信封 { dataString }，dataString 是 **原始文本**（不是 base64）
 * 所以不能一律按 base64 解 —— 否则 HTML 会被解成乱码。
 */
async function download(url, destPath) {
  const res = await stitchGet(url);
  const contentType = res.headers.get('content-type') ?? '';

  let payload;
  if (contentType.includes('application/json')) {
    const json = await res.json();
    if (typeof json.dataString === 'string') {
      const isBase64 = Boolean(json.imageMetadata);
      payload = isBase64
        ? Buffer.from(json.dataString, 'base64')
        : Buffer.from(json.dataString, 'utf8');
    } else if (typeof json.data === 'string') {
      payload = Buffer.from(json.data, 'utf8');
    } else {
      payload = Buffer.from(JSON.stringify(json, null, 2), 'utf8');
    }
  } else {
    payload = Buffer.from(await res.arrayBuffer());
  }

  mkdirSync(dirname(destPath), { recursive: true });
  writeFileSync(destPath, payload);
  return payload.length;
}

/** 按文件头判断扩展名 —— 接口报的 mimeType 不可靠（实测有 png 被标成 jpeg 的情况） */
function detectExt(buf, contentType) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 4 && buf.subarray(0, 4).toString() === 'GIF8') return 'gif';
  if (buf.length >= 4 && buf.subarray(0, 4).toString() === 'RIFF') return 'webp';
  if (contentType.includes('html') || buf.subarray(0, 9).toString().includes('<!DOCTYPE')) return 'html';
  return 'bin';
}

// ---------------------------------------------------------------- 目录约定

const C_END = {
  '微信授权登录与偏好设置': '01-wechat-auth-preferences',
  '首页广场': '02-plaza',
  'AI 智能寻局': '03-ai-discovery',
  '发起活动': '04-create-activity',
  '活动详情与报名': '05-activity-detail',
  '个人中心与信用评价': '06-profile-credit',
};

const B_END = {
  'B端-管理后台登录': '01-admin-login',
  'B端-运营数据看板': '02-ops-dashboard',
  'B端-活动审核与风控': '03-activity-review',
  'B端-官方种子活动发布': '04-official-seed-publish',
  'B端-用户管理与信用纠偏': '05-user-credit-adjust',
  'B端-AI意图检索调试台': '06-ai-intent-debug',
};

/** 屏幕标题 -> 对应的实现模块（写入索引，便于从设计稿跳到代码） */
const SCREEN_OWNER = {
  '微信授权登录与偏好设置': 'apps/app · 0008a-c-auth-and-discovery（后端 0004a-login-and-account）',
  '首页广场': 'apps/app · 0008b-c-detail-and-plaza',
  'AI 智能寻局': 'apps/app · 0008a-c-auth-and-discovery（后端 0003-retrieval-pipeline）',
  '发起活动': 'apps/app · 0008c-c-create-and-profile（后端 0005a-publish-and-status）',
  '活动详情与报名': 'apps/app · 0008b-c-detail-and-plaza（后端 0006a-enrollment-core）',
  '个人中心与信用评价': 'apps/app · 0008c-c-create-and-profile（后端 0006c-rating-and-credit）',
  'B端-管理后台登录': 'apps/admin · 0007-admin-console',
  'B端-运营数据看板': 'apps/admin · 0007-admin-console',
  'B端-活动审核与风控': 'apps/admin · 0007-admin-console',
  'B端-官方种子活动发布': 'apps/admin · 0007c-official-activity（后端 0005a-publish-and-status）',
  'B端-用户管理与信用纠偏': 'apps/admin · 0007-admin-console',
  'B端-AI意图检索调试台': 'apps/admin · 0010a-ai-debug-console（数据来自 0003-retrieval-pipeline）',
};

// ---------------------------------------------------------------- 主流程

async function main() {
  // 1. 先取项目元数据 —— screenInstances 里有 hidden 标记，可区分「最终版」与「历史迭代稿」
  const projectUrl = `https://stitch.googleapis.com/v1/projects/${PROJECT_ID}`;
  const project = await (await stitchGet(projectUrl)).json();

  const instances = (project.screenInstances ?? []).filter(
    (i) =>
      !i.hidden &&
      i.type !== 'SCREEN_INSTANCE' &&
      i.type !== 'DESIGN_SYSTEM_INSTANCE' &&
      i.sourceScreen,
  );

  if (instances.length === 0) {
    console.error('Stitch 项目未返回任何可见屏幕');
    process.exit(1);
  }

  const index = [];
  let total = 0;

  for (const instance of instances) {
    const title = instance.label ?? 'untitled';
    const slug = C_END[title] ?? B_END[title];
    if (!slug) {
      console.warn(`跳过未知屏幕：${title}`);
      continue;
    }
    const group = C_END[title] ? 'c-end' : 'b-end';
    const dir = join(OUT_DIR, 'screens', group);

    // 2. 取该屏幕的 HTML 与截图下载地址
    const screenRes = await stitchGet(
      `https://stitch.googleapis.com/v1/${instance.sourceScreen}`,
    );
    const screen = await screenRes.json();

    const htmlUrl = screen.htmlCode?.downloadUrl;
    const shotUrl = screen.screenshot?.downloadUrl;
    let bytes = 0;
    let ext = 'jpg';

    if (htmlUrl) {
      bytes += await download(htmlUrl, join(dir, `${slug}.html`));
    }
    if (shotUrl) {
      // 先下到临时名，按魔数定扩展名后再改名，避免索引与实际文件不一致
      const tmp = join(dir, `.${slug}.tmp`);
      bytes += await download(shotUrl, tmp);
      ext = detectExt(readFileSync(tmp), screen.screenshot?.mimeType ?? '');
      renameSync(tmp, join(dir, `${slug}.${ext}`));
    }

    total += bytes;
    index.push({
      title,
      group,
      slug,
      ext,
      device: screen.deviceType,
      width: screen.width,
      height: screen.height,
      owner: SCREEN_OWNER[title] ?? '',
    });
    console.log(`✓ ${group}/${slug}  (${(bytes / 1024).toFixed(0)} KB)`);
  }

  // 设计系统（token 与设计规范）—— 从项目元数据取
  if (project.designTheme?.designMd) {
    const dsPath = join(OUT_DIR, 'design-system.md');
    mkdirSync(OUT_DIR, { recursive: true });
    writeFileSync(dsPath, project.designTheme.designMd, 'utf8');
    console.log('✓ design-system.md');
  }

  // 索引由脚本生成，保证与实际文件一致
  const md = [
    '# 设计稿索引（由 scripts/fetch-design-assets.mjs 生成）',
    '',
    '> 设计稿是**跨端资产**：C 端（uni-app）与 B 端（Next.js）共用同一套设计系统。',
    '> 设计 token 与规范见 [../design-system.md](../design-system.md)。',
    '',
    '| 屏幕 | 端 | 视口 | 文件 | 实现归属 |',
    '|---|---|---|---|---|',
    ...index.map(
      (s) =>
        `| ${s.title} | ${s.group === 'c-end' ? 'C 端' : 'B 端'} | ${s.width}×${s.height} | [html](${s.group}/${s.slug}.html) · [${s.ext}](${s.group}/${s.slug}.${s.ext}) | ${s.owner} |`,
    ),
    '',
    '> 重新拉取：`STITCH_API_KEY=<key> node scripts/fetch-design-assets.mjs`',
    '',
  ].join('\n');

  writeFileSync(join(OUT_DIR, 'screens', 'README.md'), md, 'utf8');

  console.log(`\n完成：${index.length} 个屏幕，共 ${(total / 1024 / 1024).toFixed(1)} MB -> ${OUT_DIR}`);
}

main().catch((error) => {
  console.error('失败：', error.message);
  process.exit(1);
});
