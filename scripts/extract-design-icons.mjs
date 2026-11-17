/**
 * 从设计稿里**提取**图标资源 → `apps/app/src/static/icons/`。
 *
 * 依据 `harness/conventions/frontend-ui-assets.md` 的优先级：
 *   ① 优先从设计稿的 `.html` 里提取**原生** `<svg>`（或切图）；
 *   ② 没有现成切图时才生成干净的 SVG（那些在 `scripts/design-icons/` 里手写）；
 *   ③ 纯 CSS 画复杂图标 —— **禁止**。
 *
 * ## 为什么要有这个脚本（而不是手工复制粘贴）
 *
 * 「从设计稿提取」这件事**必须可重复**：设计稿改了、图标该跟着改，
 * 而「复制粘贴」会让人忘了哪个文件是抄的、抄的是哪一版。
 * 所以提取动作本身是代码，产物落盘后由 git 记录。
 *
 * 用法：`node scripts/extract-design-icons.mjs`
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const OUT_DIR = resolve(root, "apps/app/src/static/icons");
const DESIGN = resolve(
  root,
  "docs/design/screens/c-end/01-wechat-auth-preferences.html",
);

/**
 * 设计稿里 inline `<svg>` 的归属。
 *
 * `svg` 元素本身**没有名字**（Tailwind 类名只有尺寸 `w-5 h-5`），
 * 所以要靠「它在 HTML 里的位置」来认领 —— 键是它在源文件里的上下文特征。
 */
const OWNERS = [
  {
    // 微信一键授权登录按钮里的微信气泡
    match: "微信一键授权登录",
    name: "wechat",
    /** 设计稿里是 `fill-current`（继承按钮的 `text-on-primary` = 白色） */
    fill: "#ffffff",
  },
];

function extractSvgs(html) {
  const svgs = [];
  const re = /<svg\b([^>]*)>([\s\S]*?)<\/svg>/g;
  let matched = null;
  while ((matched = re.exec(html)) !== null) {
    svgs.push({
      attrs: matched[1],
      body: matched[2].trim(),
      index: matched.index,
    });
  }
  return svgs;
}

function viewBoxOf(attrs) {
  const matched = attrs.match(/viewBox="([^"]+)"/);
  return matched ? matched[1] : "0 0 24 24";
}

function buildSvg({ attrs, body }, { fill }) {
  // 设计稿用 `fill-current`（继承父级文字色）→ 落盘时烤成具体颜色
  const cleaned = body.replace(/fill-current/g, fill);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBoxOf(attrs)}" ` +
    `fill="${fill}" width="24" height="24">\n  ${cleaned}\n</svg>\n`
  );
}

const html = readFileSync(DESIGN, "utf8");
const svgs = extractSvgs(html);
mkdirSync(OUT_DIR, { recursive: true });

let written = 0;
for (const owner of OWNERS) {
  const anchor = html.indexOf(owner.match);
  if (anchor < 0) {
    console.error(`✗ 设计稿里找不到「${owner.match}」，跳过 ${owner.name}`);
    continue;
  }
  // 找**离锚点最近**的那个 inline svg（按钮图标就在锚点前面）
  const candidate = svgs
    .filter((svg) => svg.index < anchor)
    .sort((a, b) => b.index - a.index)[0];
  if (!candidate) {
    console.error(`✗ 「${owner.match}」附近没有 inline svg，跳过 ${owner.name}`);
    continue;
  }
  const file = resolve(OUT_DIR, `${owner.name}.svg`);
  writeFileSync(file, buildSvg(candidate, owner), "utf8");
  written += 1;
  console.log(`✓ 提取 ${owner.name}.svg ← 设计稿 inline <svg>（${owner.match}）`);
}

console.log(
  `\n共写入 ${written} 个文件 → apps/app/src/static/icons/` +
    "\n其余图标是「生成」的（优先级 2），源文件在 scripts/design-icons/，由 build 脚本渲染。",
);
