import { expect, test, request as playwrightRequest } from "@playwright/test";
import type { Page } from "@playwright/test";
import { ciLogin } from "./helpers";

/**
 * C08 个人中心「我发起的」的**取消活动**入口（2026-12-21 修）。
 *
 * ## 修的是什么
 *
 * 后端一直有 `POST /activities/:id/cancel`（只有发起人能取消、活动开始后不可取消），
 * 但**前端一个调用点都没有** ⇒ 个人中心「我发起的」里**没有任何取消入口**，
 * 团长只能去数据库里改。
 *
 * ## 这条用例钉住的行为
 *
 * 1. **未开始的活动** → 点「取消活动」→ 二次确认 → 确认 → 状态变「已取消」、
 *    按钮消失，**后端状态也确实是 cancelled**；
 * 2. **已开始的活动** → 点「取消活动」→ 提示「活动已开始，无法取消」，
 *    且**不调取消接口**（前端先拦一道，不浪费一次注定被拒的请求）。
 *
 * ⚠️ **「已开始」怎么造**：后端**拒绝**创建 `scheduledAt` 在过去的活动
 * （`activity.service.ts` 的创建校验）⇒ 造不出来，只能 **mock 列表接口**。
 */
const API_URL = process.env.E2E_API_URL ?? "http://localhost:3000/api/v1";

/** 登录拿令牌（开发码 ⇒ 固定账号，重复跑幂等）。 */
async function loginAs(code: string): Promise<{ accessToken: string }> {
  const apiContext = await playwrightRequest.newContext();
  try {
    const res = await apiContext.post(`${API_URL}/auth/login/wechat`, {
      data: { code },
    });
    expect(res.ok()).toBeTruthy();
    return (await res.json()) as { accessToken: string };
  } finally {
    await apiContext.dispose();
  }
}

/**
 * 造一个**我发起的、未开始**的活动（真接口 ⇒ 真数据）。
 *
 * ⚠️ 标题别带「联系方式」这类词 —— 内容合规层会把它当**引流行为**拦掉
 * （422 `MODERATION_REJECTED`）。
 */
async function createHostedActivity(title: string): Promise<string> {
  const { accessToken } = await loginAs("dev-wechat-code-ci-test-account");
  const apiContext = await playwrightRequest.newContext();
  try {
    const future = new Date();
    future.setDate(future.getDate() + 7);
    const res = await apiContext.post(`${API_URL}/activities`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      data: {
        title,
        description: "C08 用例的活动",
        category: "sports",
        tags: ["羽毛球"],
        city: "上海",
        district: "浦东",
        address: "测试地址 200 号",
        meetingFeature: "穿蓝色外套",
        hostContactPhone: "13800138000",
        scheduledAt: future.toISOString(),
        durationMinutes: 120,
        capacity: 8,
      },
    });
    expect(res.ok()).toBeTruthy();
    return ((await res.json()) as { id: string }).id;
  } finally {
    await apiContext.dispose();
  }
}

/** 打开个人中心的「我发起的」tab。 */
async function openHostedTab(page: Page): Promise<void> {
  await page.goto("/#/pages/profile/index");
  await page.waitForTimeout(2500);
  await page.getByText("我发起的").click();
  await page.waitForTimeout(800);
}

test.describe("C08 个人中心取消活动", () => {
  // ⚠️ 给足时间：H5 是 vite dev server（按需编译，首次加载要现编译）。
  test.setTimeout(120_000);

  test("未开始的活动：二次确认后取消成功，状态变「已取消」且后端也取消了", async ({
    page,
  }) => {
    const title = `e2e C08 待取消的局 ${Date.now()}`;
    const activityId = await createHostedActivity(title);

    await ciLogin(page);
    await openHostedTab(page);

    const item = page.locator(".list-item", { hasText: title });
    await expect(item).toBeVisible({ timeout: 20_000 });

    // ① 点「取消活动」→ 二次确认弹窗（uni.showModal）
    await item.locator(".list-item__action--danger").click();
    const confirm = page.getByText("确认取消", { exact: true });
    await expect(confirm).toBeVisible({ timeout: 15_000 });

    // ② 确认
    await confirm.click();
    await expect(page.getByText("已取消").first()).toBeVisible({
      timeout: 20_000,
    });
    // 按钮消失（已取消的活动不再给取消入口）
    await expect(
      page
        .locator(".list-item", { hasText: title })
        .locator(".list-item__action--danger"),
    ).toHaveCount(0);

    // ③ **后端状态**也确实是 cancelled（不是只改了前端显示）
    const { accessToken } = await loginAs("dev-wechat-code-ci-test-account");
    const apiContext = await playwrightRequest.newContext();
    try {
      const res = await apiContext.get(`${API_URL}/activities/${activityId}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      expect(res.ok()).toBeTruthy();
      const body = (await res.json()) as { status: string };
      expect(body.status).toBe("cancelled");
    } finally {
      await apiContext.dispose();
    }
  });

  test("已开始的活动：提示「活动已开始，无法取消」，且不调取消接口", async ({
    page,
  }) => {
    // ⚠️ **mock 列表接口** —— 后端拒绝创建「已经开始」的活动，造不出来
    // ⚠️ **1 小时前**开始（不是 2 小时）—— 2 小时前 + 120 分钟时长 = **恰好已结束**
    // ⇒ 会走「导出报名表」分支，而不是「取消活动」分支。
    const started = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    await page.route(
      (url) => url.pathname === "/api/v1/activities/hosted-by-me",
      async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            items: [
              {
                id: "55555555-5555-4555-8555-555555555555",
                hostId: "66666666-6666-4666-8666-666666666666",
                hostNickname: "测试团长",
                hostCreditScore: 70,
                hostRatingAverage: null,
                hostRatingCount: 0,
                isOfficial: false,
                title: "e2e C08 已开始的局",
                coverUrl: null,
                description: "",
                category: "sports",
                tags: [],
                city: "上海",
                district: "浦东",
                cityCode: "310000",
                districtCode: "310115",
                address: "测试地址 300 号",
                venueNotes: null,
                equipmentNotes: null,
                meetingFeature: null,
                latitude: null,
                longitude: null,
                scheduledAt: started,
                durationMinutes: 120,
                capacity: 8,
                enrolledCount: 0,
                feeMode: "aa",
                feeCents: null,
                status: "ongoing",
                aiSummary: null,
                createdAt: new Date().toISOString(),
              },
            ],
            total: 1,
            page: 1,
            pageSize: 20,
          }),
        });
      },
    );

    // 记录有没有真的调取消接口
    let cancelCalls = 0;
    await page.route(
      (url) => url.pathname.endsWith("/cancel"),
      async (route) => {
        cancelCalls++;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({}),
        });
      },
    );

    await ciLogin(page);
    await openHostedTab(page);

    const item = page.locator(".list-item", { hasText: "e2e C08 已开始的局" });
    await expect(item).toBeVisible({ timeout: 20_000 });

    // 点「取消活动」⇒ **提示**，不调接口
    await item.locator(".list-item__action--danger").click();
    await expect(page.getByText("活动已开始，无法取消").first()).toBeVisible({
      timeout: 15_000,
    });
    expect(cancelCalls, "已开始的活动不该调取消接口").toBe(0);
    // 也没有二次确认弹窗（前端先拦住了）
    await expect(page.getByText("确认取消", { exact: true })).toHaveCount(0);
  });
});
