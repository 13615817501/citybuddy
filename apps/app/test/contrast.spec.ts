import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * **文字与其底色的对比度守卫**（WCAG）。
 *
 * ## 为什么要有这条
 *
 * 2026-12-26 实测踩到：活动详情页绿色「团长联系方式」区块的标题
 * 用的是 `--cb-on-tertiary-container`（#67f4b7），底色却是
 * `--cb-tertiary-fixed`（#6ffbbe）⇒ **对比度 1.07:1** ⇒
 * 那几个字**几乎看不见**。
 *
 * ⚠️ **颜色不对不会让任何功能测试变红** —— 页面照样渲染、照样能点、
 * e2e 照样全绿 ⇒ **只有人眼（或这条守卫）能发现**。
 * 这就是「看得见」这件事必须有**机械守卫**的理由。
 *
 * ## 断言的是什么
 *
 * 断言**属性**（「这块文字看得清」），**不是**断言**实现**
 * （「必须用哪个 token」）—— 后者会把实现锁死，改配色就得改测试。
 */

/* -------------------------------------------------------------------------- */
/* 对比度计算（WCAG 2.x 相对亮度公式）                                          */
/* -------------------------------------------------------------------------- */

/** `#rrggbb` ⇒ 相对亮度。 */
function relativeLuminance(hex: string): number {
  const channels = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

/** 两个颜色之间的对比度（1:1 ~ 21:1）。 */
export function contrastRatio(foreground: string, background: string): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/* -------------------------------------------------------------------------- */
/* 色板                                                                        */
/* -------------------------------------------------------------------------- */

const TOKENS = readFileSync(
  resolve(__dirname, "../src/styles/tokens.scss"),
  "utf8",
);

/** 从 `tokens.scss` 取一个 token 的十六进制值。 */
function token(name: string): string {
  const match = TOKENS.match(new RegExp(`--cb-${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!match) throw new Error(`tokens.scss 里没有 --cb-${name}`);
  return match[1].toLowerCase();
}

/** WCAG AA 对**正文**的最低对比度。 */
const AA_NORMAL_TEXT = 4.5;

/* -------------------------------------------------------------------------- */
/* 从页面样式里取出「某个区块底色 + 该区块里各段文字色」                          */
/* -------------------------------------------------------------------------- */

/** 页面样式块（`<style scoped>` 里的内容）。 */
function styleOf(pageFile: string): string {
  const source = readFileSync(
    resolve(__dirname, "../src/pages", pageFile),
    "utf8",
  );
  const match = source.match(/<style[^>]*>([\s\S]*?)<\/style>/);
  if (!match) throw new Error(`${pageFile} 里没有 <style> 块`);
  return match[1];
}

/** 某条 CSS 规则里的某个属性值（按类名取第一条匹配规则）。 */
function cssValue(css: string, selector: string, property: string): string {
  const rule = new RegExp(`\\${selector}\\s*\\{([^}]*)\\}`).exec(css);
  if (!rule) throw new Error(`样式里找不到 ${selector}`);
  const value = new RegExp(`${property}\\s*:\\s*([^;]+)`).exec(rule[1]);
  if (!value) throw new Error(`${selector} 里没有 ${property}`);
  return value[1].trim();
}

/** 把 `var(--cb-xxx)` 解析成十六进制色值。 */
function resolveColor(value: string): string {
  const varMatch = /var\(--cb-([a-z0-9-]+)\)/.exec(value);
  if (!varMatch) throw new Error(`不是 token 引用：${value}`);
  return token(varMatch[1]);
}

/**
 * 某页面里**一块彩色底**上的文字色是否都够清楚。
 *
 * @param pageFile 页面文件名（相对 `src/pages`）
 * @param blockSelector 底色那一块的类名（如 `.contact`）
 * @param textSelectors 该块里**带文字**的类名
 */
function assertBlockTextIsLegible(
  pageFile: string,
  blockSelector: string,
  textSelectors: string[],
): void {
  const css = styleOf(pageFile);
  const background = resolveColor(cssValue(css, blockSelector, "background"));
  for (const selector of textSelectors) {
    const foreground = resolveColor(cssValue(css, selector, "color"));
    const ratio = contrastRatio(foreground, background);
    expect(
      ratio,
      `${pageFile} 的 ${selector}：文字 ${foreground} 压在底色 ${background} 上，` +
        `对比度只有 ${ratio.toFixed(2)}:1（AA 需要 ${AA_NORMAL_TEXT}:1）`,
    ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
  }
}

/* -------------------------------------------------------------------------- */
/* 断言                                                                        */
/* -------------------------------------------------------------------------- */

describe("彩色底上的文字必须看得清（WCAG AA）", () => {
  it("活动详情页「团长联系方式」绿块：标题与号码都过 AA", () => {
    // ⚠️ **这条断言就是 2026-12-26 那个 bug 的机械守卫** ——
    // 修之前「团长联系方式」用的是 `--cb-on-tertiary-container`（#67f4b7），
    // 压在 `--cb-tertiary-fixed`（#6ffbbe）上只有 **1.07:1** ⇒ 几乎看不见。
    assertBlockTextIsLegible("activity-detail/index.vue", ".contact", [
      ".contact__label",
      ".contact__phone",
      ".contact__hint",
    ]);
  });

  it("⚠️ 跨族用 token 就是「浅底浅字」—— 这是上面那个 bug 的机制", () => {
    // ⚠️ **这条断言把「为什么不能用那个 token」钉住** ——
    // `--cb-on-tertiary-container` 属于 `--cb-tertiary-container` 那一族，
    // 放到 `--cb-tertiary-fixed`（浅绿）上就看不见了。
    // ⇒ 结论：**token 的名字是配对关系**（`on-X` 配 `X`）。
    const wrong = contrastRatio(
      token("on-tertiary-container"),
      token("tertiary-fixed"),
    );
    expect(wrong).toBeLessThan(AA_NORMAL_TEXT);

    // 配对的那个则完全够用
    const right = contrastRatio(
      token("on-tertiary-fixed"),
      token("tertiary-fixed"),
    );
    expect(right).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
  });
});
