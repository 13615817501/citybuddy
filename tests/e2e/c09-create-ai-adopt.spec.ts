import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { ciLogin } from "./helpers";

/**
 * C09 发局页「AI 帮写」**不能静默覆盖用户已填的标题**（2026-12-22 修）。
 *
 * ## 修的是什么
 *
 * 原来的「采用此文案」会**同时**写 `title` 与 `description` ⇒
 * 用户自己写的标题**无声无息**被 AI 的标题顶掉了
 * （而按钮字面上只说「采用此文案」）。
 *
 * 现在的规则：
 * - 「采用此文案」**只回填正文**；
 * - 标题**本来就是空的** ⇒ 顺带回填 AI 标题（没什么可覆盖的）；
 * - 标题**已有内容** ⇒ 一律保留；换成 AI 标题要**明确点「采用标题」**。
 *
 * ## 这条用例钉住的行为
 *
 * 1. 已填标题 → 点「采用此文案」→ **标题不变**、正文换成 AI 的；
 * 2. 空标题 → 点「采用此文案」→ 标题被回填；
 * 3. 已填标题 → 点「**采用标题**」→ 标题才被替换。
 */
const AI_TITLE = "AI 生成的标题：周六滨江羽毛球新手局";
const AI_DESC = "AI 生成的正文：新手友好，包场地，装备可租。";

/** mock 帮写接口（真调 AI 会飘，而且这里要的是**确定**的标题）。 */
async function mockCopywriting(page: Page): Promise<void> {
  await page.route(
    (url) => url.pathname === "/api/v1/activities/copywriting",
    async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          title: AI_TITLE,
          description: AI_DESC,
          tags: [],
          engine: "ai",
          degraded: false,
        }),
      });
    },
  );
}

/** 打开发局页。 */
async function openCreatePage(page: Page): Promise<void> {
  await ciLogin(page);
  await page.goto("/#/pages/create/index");
  await page.waitForTimeout(2500);
}

/** 填活动主题（标题框）。 */
async function fillTitle(page: Page, value: string): Promise<void> {
  await page
    .locator(".card", { hasText: "活动主题" })
    .locator("input")
    .fill(value);
}

/** 点「AI 一键生成」并等预览出现。 */
async function generatePreview(page: Page): Promise<void> {
  // ⚠️ 点 **uni-button 本身**，不是里面的 span —— 点 span 会被外层按钮拦截
  // （"intercepts pointer events"，2026-12-22 实测）。
  await page.locator("uni-button").filter({ hasText: "AI 一键生成" }).click();
  await expect(page.locator(".ai__preview")).toBeVisible({ timeout: 30_000 });
}

/** 读当前标题框的值。 */
async function readTitle(page: Page): Promise<string> {
  return page
    .locator(".card", { hasText: "活动主题" })
    .locator("input")
    .inputValue();
}

test.describe("C09 AI 帮写不覆盖用户标题", () => {
  // ⚠️ 给足时间：H5 是 vite dev server（按需编译，首次加载要现编译）。
  test.setTimeout(120_000);

  test("标题已填：点「采用此文案」标题不变，正文被回填", async ({ page }) => {
    await mockCopywriting(page);
    await openCreatePage(page);

    await fillTitle(page, "我自己写的标题");
    await generatePreview(page);

    // 预览区展示 AI 标题，但**标明是建议**
    await expect(page.locator(".ai__preview-title")).toHaveText(AI_TITLE);
    await expect(page.getByText("标题仅为建议")).toBeVisible();

    // 点「采用此文案」
    await page.getByText("采用此文案").click();
    await page.waitForTimeout(600);

    // ⚠️ **标题必须不变**（这是本次修的核心）
    expect(await readTitle(page), "已填的标题不该被 AI 顶掉").toBe(
      "我自己写的标题",
    );
    // 正文被回填
    await expect(page.locator(".ai__textarea textarea")).toHaveValue(AI_DESC);
  });

  test("标题为空：点「采用此文案」标题被回填", async ({ page }) => {
    await mockCopywriting(page);
    await openCreatePage(page);

    await generatePreview(page);
    await page.getByText("采用此文案").click();
    await page.waitForTimeout(600);

    expect(await readTitle(page)).toBe(AI_TITLE);
  });

  test("明确点「采用标题」：标题才被替换", async ({ page }) => {
    await mockCopywriting(page);
    await openCreatePage(page);

    await fillTitle(page, "我自己写的标题");
    await generatePreview(page);

    await page.getByText("采用标题").click();
    await page.waitForTimeout(600);

    expect(await readTitle(page)).toBe(AI_TITLE);
  });
});
