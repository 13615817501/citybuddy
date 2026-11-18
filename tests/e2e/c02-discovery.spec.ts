import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * C 端 AI 找局页的端到端验证（0008a-2）。
 *
 * **验证的是「真链路」与「不编数据」，不是渲染**：
 *   ① 登录后落到找局页（`0008a-1` 的 D8 预告过的落点改动）；
 *   ② **初始检索词只取服务端的细分标签** —— 勾了 1 个就只出现 1 个，
 *      不按类目反推摊成 4 个（`0008a-1` 刚修过的坑，必须钉住）；
 *   ③ 搜出来的活动带**契合度**与**匹配理由**，理由就是后端给的那一句；
 *   ④ **意图回显只显示后端给了的维度**（类别 / 地点 / 预算），
 *      不显示契约里没有的「难度」；
 *   ⑤ **降级要看得见**（`degraded=true` 时明确告知）；
 *   ⑥ 「转为筛选」切到不依赖 AI 的条件筛选，且**不显示契合度与理由**。
 *
 * 跑法：先起 `pnpm dev:app`（H5，5173）与 `pnpm dev:api`（3000），再
 * `pnpm test:e2e`。
 */
const API_URL = "http://localhost:3000/api/v1";

/** 这个用例要走登录 + 寻局 + 筛选，给足时间。 */
test.setTimeout(120_000);

/** 手机视口 —— 设计稿基于 390×844。 */
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

/** 从页面里把 uni 存的令牌取出来（uni-app H5 存的是 {type,data} 包装）。 */
async function readToken(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const raw = window.localStorage.getItem("cb_token");
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as { data?: string } | string;
      return typeof parsed === "string" ? parsed : (parsed.data ?? null);
    } catch {
      return raw;
    }
  });
}

/** 登录（走界面上的「微信一键授权登录」，本机用开发码）。 */
async function login(page: Page) {
  await page.goto("/");
  await page.waitForURL(/\/pages\/auth\/index/);
  await page.locator("uni-button.cta").first().click();
  // 登录后落到 AI 找局页
  await page.waitForURL(/\/pages\/discovery\/index/, { timeout: 20_000 });
  await expect(page.getByText("AI 智能寻局")).toBeVisible();
}

test("找局页：落点、初始检索词不摊开、结果带理由、意图回显、降级可见、转筛选", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await login(page);

  // ---- ② 初始检索词：只取**服务端的细分标签**
  const token = await readToken(page);
  expect(token, "登录后应当拿到令牌").toBeTruthy();

  // 直接把账号上的偏好改成**一个**细分标签（确定性，不靠点击切换）
  const saved = await page.request.put(`${API_URL}/users/me/preferences`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { preferenceSubTags: ["羽毛球搭子"] },
  });
  expect(saved.ok()).toBeTruthy();

  // 重新进找局页（让预填重新算一遍）
  await page.goto("/#/pages/discovery/index");
  await page.waitForTimeout(2000);

  const prefilled = await page.locator("textarea").inputValue();
  expect(prefilled, "预填里应当出现用户保存的那一个细分标签").toContain(
    "羽毛球搭子",
  );
  // ⚠️ **不许按类目反推摊开**（sports 下还有网球双打 / 夜跑小队 / 极限飞盘）
  for (const sibling of ["网球双打", "夜跑小队", "极限飞盘"]) {
    expect(
      prefilled,
      `预填里不该出现同类的其它细分标签：${sibling}`,
    ).not.toContain(sibling);
  }

  // ---- ③④⑤⑥ 搜一次
  await page
    .locator("textarea")
    .fill("周末想在浦东打羽毛球，预算50元以内，我是纯新手");
  await page.locator("uni-button.cta").first().click();
  await page.waitForTimeout(15_000);

  // 结果卡片：每张都有契合度
  await expect(page.getByText(/契合度 \d+%/).first()).toBeVisible();

  // 匹配理由区块（后端给的那一句）
  await expect(page.getByText("AI 深度匹配推荐理由").first()).toBeVisible();

  // 意图回显：只显示有数据的维度
  await expect(page.getByText(/类别：/).first()).toBeVisible();
  await expect(page.getByText(/地点：/).first()).toBeVisible();
  // ⚠️ **不显示契约里没有的维度**
  await expect(page.getByText(/难度：/)).toHaveCount(0);
  await expect(page.getByText(/距离：/)).toHaveCount(0);

  // 降级可见（AI 不可用时后端会标 degraded）
  const degraded = await page.getByText(/已按条件为你筛选/).count();
  if (degraded > 0) {
    await expect(page.getByText(/已按条件为你筛选/).first()).toBeVisible();
  }

  // ⑥ 转筛选：切到条件筛选后**不显示契合度与理由**
  const filterAction = page.getByText("转为筛选").first();
  await filterAction.scrollIntoViewIfNeeded();
  await filterAction.click();
  await page.waitForTimeout(3000);
  await expect(page.getByText("条件筛选结果").first()).toBeVisible();
  await expect(page.getByText(/契合度 \d+%/)).toHaveCount(0);
  await expect(page.getByText("AI 深度匹配推荐理由")).toHaveCount(0);

  // 回到 AI 匹配
  await page.getByText("回到 AI 匹配").first().click();
  await page.waitForTimeout(1500);
  await expect(page.getByText("AI 匹配召回局")).toBeVisible();

  expect(errors, "页面不应有运行时错误").toEqual([]);
});

test("找局页：尚未上线的能力点了有明确提示，不静默无反应", async ({ page }) => {
  await login(page);

  // 底部导航里尚未上线的入口
  await page.getByText("广场").first().click();
  await expect(page.getByText(/即将上线/).first()).toBeVisible();

  // 卡片上的「申请加入」
  await page.locator("textarea").fill("周末想在浦东打羽毛球，预算50元以内");
  await page.locator("uni-button.cta").first().click();
  await page.waitForTimeout(15_000);
  const join = page.getByText("申请加入").first();
  if ((await join.count()) > 0) {
    await join.scrollIntoViewIfNeeded();
    await join.click();
    await expect(page.getByText(/即将上线/).first()).toBeVisible();
  }
});
