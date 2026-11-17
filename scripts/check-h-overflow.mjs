/**
 * 横向溢出的**可复用诊断脚本**。
 *
 * 用法：
 *   node scripts/check-h-overflow.mjs                        # 默认查本地 H5 授权页
 *   node scripts/check-h-overflow.mjs http://host/path 424 576
 *
 * 输出：视口宽 / innerWidth / clientWidth / scrollWidth、**越界元素清单**、
 * 以及最外层容器的 computed style —— 这四项合起来能区分三种情况：
 *   ① 文档被撑宽（scrollWidth > clientWidth）→ 有元素越界，看清单；
 *   ② 文档没被撑宽但仍看得到横向滚动条 → 滚动条在**别的元素**上（看 computed style）；
 *   ③ 一切正常 → **你测的不是用户那个环境**（缓存 / 视口宽度 / 访问的地址不同）。
 */
import { chromium } from "@playwright/test";

const url = process.argv[2] ?? "http://localhost:5173/#/pages/auth/index";
const width = Number(process.argv[3] ?? 424);
const height = Number(process.argv[4] ?? 700);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width, height } });
await page.goto(url);
await page.waitForTimeout(2500);

const report = await page.evaluate(() => {
  const de = document.documentElement;
  const vw = de.clientWidth;
  const offenders = [];
  for (const el of document.querySelectorAll("*")) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    if (r.right > vw + 0.5 || r.left < -0.5) {
      const cls =
        typeof el.className === "string"
          ? el.className
          : (el.className?.baseVal ?? "");
      offenders.push({
        sel: el.tagName.toLowerCase() + (cls ? "." + cls.slice(0, 40) : ""),
        left: Math.round(r.left),
        right: Math.round(r.right),
        width: Math.round(r.width),
        position: getComputedStyle(el).position,
      });
    }
  }
  const cs = (sel, prop) => {
    const el = document.querySelector(sel);
    return el ? getComputedStyle(el)[prop] : "(无此元素)";
  };
  return {
    innerWidth: window.innerWidth,
    clientWidth: vw,
    docScrollWidth: de.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    offenders: offenders.slice(0, 15),
    styles: {
      "html overflow-x": cs("html", "overflowX"),
      "body overflow-x": cs("body", "overflowX"),
      "uni-page-body overflow-x": cs("uni-page-body", "overflowX"),
      ".page overflow-x": cs(".page", "overflowX"),
      ".page width": cs(".page", "width"),
    },
  };
});

console.log(`URL: ${url}  视口: ${width}x${height}\n`);
console.log(`innerWidth          ${report.innerWidth}`);
console.log(`clientWidth         ${report.clientWidth}`);
console.log(`documentElement.sw  ${report.docScrollWidth}`);
console.log(`body.scrollWidth    ${report.bodyScrollWidth}`);
console.log(
  `→ 文档被撑宽？      ${
    report.docScrollWidth > report.clientWidth ? "✗ 是（有横向滚动条）" : "✓ 否"
  }`,
);
console.log("\n最外层容器的 computed style：");
for (const [k, v] of Object.entries(report.styles)) console.log(`  ${k.padEnd(26)} ${v}`);
console.log(`\n越界元素（${report.offenders.length}）：`);
for (const o of report.offenders) {
  console.log(
    `  ${o.sel} | left ${o.left} right ${o.right} w ${o.width} | ${o.position}`,
  );
}
if (report.offenders.length === 0) {
  console.log("  （没有元素越界）→ 若仍看到横向滚动条，问题不在这个页面的 DOM 上。");
}

await page.screenshot({ path: "backups/screenshots/overflow-check.png" });
console.log("\n截图：backups/screenshots/overflow-check.png");
await browser.close();
