/**
 * 把 B 端设计稿 HTML 渲染成截图（**不依赖任何 CDN**）。
 *
 * ## 为什么需要它
 *
 * stitch 导出的截图是**坏的**：它的渲染器拉不到 `cdn.tailwindcss.com`，
 * 于是页面以**无样式**状态被拍照 —— 白屏 / 黑屏 / 文字全是默认黑体。
 * 实测 6 张图：01 全黑、04/06 纯白、02/03/05 是 92% 纯白的无样式页面。
 * **HTML 本身是完好的**（类名齐全），坏的只是 stitch 的截图管线。
 *
 * ## 本脚本做什么
 *
 * 1. 从设计稿 HTML 里**抽出内嵌的 Tailwind config**（设计稿自带一份）；
 * 2. 用仓库里的 Tailwind CLI **本地构建** CSS（`apps/admin/node_modules/.bin/tailwindcss`）；
 * 3. 把 Google Fonts 外链换成本地 **fontsource** 的 woff2（`@font-face` 内联）
 *    —— 与 admin 应用同款自托管字体，不走被墙的域名；
 * 4. 用 Playwright 按设计稿的原始尺寸截图，**覆盖**目标图片文件。
 *
 * ## 用法
 *
 * ```bash
 * node scripts/render-design-screenshots.mjs            # 渲染全部
 * node scripts/render-design-screenshots.mjs 01 03      # 只渲染指定序号
 * ```
 *
 * ⚠️ **产物是「本地渲染的结果」，不是 stitch 的原始截图** —— 但两者视觉应当一致
 * （同一份 HTML + 同一套 token）。设计稿更新后重跑即可。
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DESIGN_DIR = join(REPO, "docs/design/screens/b-end");
/**
 * 预览输出目录 —— **不覆盖仓库里的 stitch 原图**。
 *
 * ⚠️ 仓库里的设计图**必须是 stitch 自己生成的**（那是设计稿的事实来源）；
 * 这个脚本只是「stitch 存下来的截图是空白渲染」时的**查看用兜底**。
 */
const PREVIEW_DIR = join(REPO, ".design-preview");
const WORK_DIR = join(REPO, ".design-render-tmp");
const FONT_DIR = join(REPO, "apps/admin/node_modules/@fontsource-variable");

/**
 * Tailwind CLI 的 **JS 入口**（不是 `.bin/tailwindcss` —— 那是 Windows 上的
 * shell 包装脚本，Node 的 `execFile` 拉不动）。
 *
 * 走 pnpm 的扁平目录找版本号（`tailwindcss@3.4.19_...`），避免写死版本。
 */
function findTailwindCli() {
  const pnpmDir = join(REPO, "node_modules/.pnpm");
  const match = readdirSync(pnpmDir).find((name) =>
    name.startsWith("tailwindcss@"),
  );
  if (!match) return null;
  const cli = join(
    pnpmDir,
    match,
    "node_modules/tailwindcss/lib/cli.js",
  );
  return existsSync(cli) ? cli : null;
}

/** 设计稿清单：序号 → { html, 图片输出名, 视口宽高 } */
const SCREENS = [
  { id: "01", html: "01-admin-login.html", image: "01-admin-login.jpg", width: 1920, height: 1536 },
  { id: "02", html: "02-ops-dashboard.html", image: "02-ops-dashboard.png", width: 1920, height: 2154 },
  { id: "03", html: "03-activity-review.html", image: "03-activity-review.png", width: 1920, height: 1536 },
  { id: "04", html: "04-official-seed-publish.html", image: "04-official-seed-publish.png", width: 1920, height: 1690 },
  { id: "05", html: "05-user-credit-adjust.html", image: "05-user-credit-adjust.jpg", width: 2112, height: 1894 },
  { id: "06", html: "06-ai-intent-debug.html", image: "06-ai-intent-debug.jpg", width: 1920, height: 2766 },
];

/** 抽出设计稿内嵌的 `tailwind.config={...}`。 */
function extractTailwindConfig(html) {
  const match = html.match(/tailwind\.config\s*=\s*(\{[\s\S]*?\});<\/script>/);
  if (!match) throw new Error("设计稿里找不到内嵌的 tailwind.config");
  return match[1];
}

/**
 * 把 Google Fonts 外链换成本地 fontsource 的 @font-face。
 *
 * ⚠️ 字体文件走 **file:// 绝对路径**（base64 内嵌会让 CSS 体积翻几倍）。
 */
function inlineLocalFonts(html) {
  const symbols = join(
    FONT_DIR,
    "material-symbols-outlined/files/material-symbols-outlined-latin-wght-normal.woff2",
  );
  const jakarta = join(
    FONT_DIR,
    "plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2",
  );
  const fontCss = `
@font-face {
  font-family: 'Plus Jakarta Sans';
  src: url('file:///${jakarta.replace(/\\/g, "/")}') format('woff2');
  font-weight: 200 800;
  font-display: block;
}
@font-face {
  font-family: 'Material Symbols Outlined';
  src: url('file:///${symbols.replace(/\\/g, "/")}') format('woff2');
  font-weight: 100 700;
  font-display: block;
}`;

  // 去掉 Google Fonts 的 link 与 preconnect
  let out = html
    .replace(/<link[^>]*fonts\.googleapis\.com[^>]*>/g, "")
    .replace(/<link[^>]*fonts\.gstatic\.com[^>]*>/g, "");

  // 把 font-family 改成自托管的族名（fontsource 的 CSS 变量名不同）
  out = out.replace(/Plus\+Jakarta\+Sans/g, "Plus Jakarta Sans");
  out = out.replace(/Material\+Symbols\+Outlined/g, "Material Symbols Outlined");

  // 注入 @font-face
  out = out.replace("</head>", `${fontCss}\n</head>`);
  return out;
}

/** 用本地 Tailwind CLI 构建 CSS。 */
function buildCss(html, id, cliPath) {
  const config = extractTailwindConfig(html);
  const configPath = join(WORK_DIR, `tw-${id}.config.cjs`);
  const cssPath = join(WORK_DIR, `tw-${id}.css`);
  const inputPath = join(WORK_DIR, `input-${id}.html`);
  const tailwindInput = join(WORK_DIR, `tailwind-${id}.css`);

  // ⚠️ **content 必须显式指到设计稿 HTML** —— 设计稿里的 config 没有 content
  // （CDN 版不需要，Tailwind 会扫整页），本地 CLI 版必须给，否则扫不到任何类名。
  //
  // ⚠️ 设计稿里的 config 是 **JS 对象字面量**（键没有引号），
  // `JSON.parse` 会失败 → 用 `new Function` 求值成真对象。
  const configObject = new Function(`return ${config}`)();
  const configWithContent = {
    ...configObject,
    content: [inputPath.replace(/\\/g, "/")],
  };

  writeFileSync(
    configPath,
    `module.exports = ${JSON.stringify(configWithContent, null, 2)};`,
  );
  writeFileSync(inputPath, inlineLocalFonts(html));
  // Tailwind CLI 的 -i 要的是**含 @tailwind 指令的 CSS**，不是 HTML
  writeFileSync(
    tailwindInput,
    "@tailwind base;\n@tailwind components;\n@tailwind utilities;\n",
  );

  execFileSync(
    process.execPath,
    [
      cliPath,
      "-c", configPath,
      "-i", tailwindInput,
      "-o", cssPath,
      "--minify",
    ],
    { cwd: WORK_DIR, stdio: ["ignore", "ignore", "inherit"] },
  );
  return { cssPath, inputPath };
}

async function main() {
  const only = process.argv.slice(2);
  const targets = only.length
    ? SCREENS.filter((s) => only.includes(s.id))
    : SCREENS;

  const cliPath = findTailwindCli();
  if (!cliPath) {
    console.error("找不到 tailwindcss 的 CLI 入口（node_modules/.pnpm/tailwindcss@*）");
    process.exit(1);
  }

  mkdirSync(WORK_DIR, { recursive: true });
  mkdirSync(PREVIEW_DIR, { recursive: true });
  const browser = await chromium.launch();

  try {
    for (const screen of targets) {
      const htmlPath = join(DESIGN_DIR, screen.html);
      const html = readFileSync(htmlPath, "utf8");
      const { cssPath, inputPath } = buildCss(html, screen.id, cliPath);

      const css = readFileSync(cssPath, "utf8");
      const page = await browser.newPage({
        viewport: { width: screen.width, height: screen.height },
        deviceScaleFactor: 1,
      });
      // ⚠️ **不等 load** —— 设计稿引用了 `lh3.googleusercontent.com` 的示例图，
      // 那个域名在本机可能不通，等 `load` 会一直卡到超时（04 就是这么挂的）。
      // `domcontentloaded` + 固定等待足够：样式与字体都是本地注入的。
      await page.goto(`file:///${inputPath.replace(/\\/g, "/")}`, {
        waitUntil: "domcontentloaded",
        timeout: 15_000,
      });
      await page.addStyleTag({ content: css });
      await page.waitForTimeout(1500);
      await page.screenshot({
        path: join(PREVIEW_DIR, screen.image),
        fullPage: false,
      });
      await page.close();
      console.log(`✓ ${screen.id} → .design-preview/${screen.image}`);
    }
  } finally {
    await browser.close();
    rmSync(WORK_DIR, { recursive: true, force: true });
  }
}

await main();
