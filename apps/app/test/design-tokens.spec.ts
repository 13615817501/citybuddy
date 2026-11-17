import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * 设计 token 与**设计稿**对齐的护栏。
 *
 * 设计稿 C01（`docs/design/screens/c-end/01-wechat-auth-preferences.html`）里
 * 有一份 Tailwind 配置，那才是色板的**事实源** —— 本页面的所有颜色都从它取。
 * 这里的期望值逐条抄自那份配置。
 *
 * ⚠️ **为什么值得单独一条测试**：颜色漂了不会让任何功能测试变红，
 * 但截图一对比就是「不像设计稿」—— 而且往往没人第一时间想到是 token 被改了。
 * 把色板钉住，改 token 时就会立刻看到这条断言红。
 */
const TOKENS = readFileSync(
  resolve(__dirname, "../src/styles/tokens.scss"),
  "utf8",
);

function token(name: string): string {
  const match = TOKENS.match(new RegExp(`--cb-${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!match) throw new Error(`tokens.scss 里没有 --cb-${name}`);
  return match[1].toLowerCase();
}

/** 设计稿 tailwind.config 里的颜色（逐条抄自 C01）。 */
const DESIGN = {
  primary: "#3525cd",
  "primary-container": "#4f46e5",
  "primary-fixed": "#e2dfff",
  "primary-fixed-dim": "#c3c0ff",
  "on-primary": "#ffffff",
  "on-primary-container": "#dad7ff",
  "on-primary-fixed-variant": "#3323cc",
  secondary: "#712ae2",
  "secondary-container": "#8a4cfc",
  "secondary-fixed": "#eaddff",
  "on-secondary": "#ffffff",
  "on-secondary-fixed": "#25005a",
  tertiary: "#005338",
  "tertiary-container": "#006e4b",
  "tertiary-fixed": "#6ffbbe",
  "on-tertiary-container": "#67f4b7",
  "on-tertiary-fixed": "#002113",
  surface: "#faf8ff",
  "surface-container-lowest": "#ffffff",
  "surface-container-low": "#f2f3ff",
  "surface-container": "#eaedff",
  "surface-container-high": "#e2e7ff",
  "surface-container-highest": "#dae2fd",
  "surface-variant": "#dae2fd",
  "on-surface": "#131b2e",
  "on-surface-variant": "#464555",
  outline: "#777587",
  "outline-variant": "#c7c4d8",
  error: "#ba1a1a",
  "error-container": "#ffdad6",
} as const;

describe("设计 token 与 C01 设计稿对齐", () => {
  for (const [name, expected] of Object.entries(DESIGN)) {
    it(`--cb-${name} = ${expected}`, () => {
      expect(token(name)).toBe(expected);
    });
  }
});
