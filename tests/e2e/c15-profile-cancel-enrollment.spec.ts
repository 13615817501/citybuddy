import { expect, test, request as playwrightRequest } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * C15 个人中心「我参与的」列表里的「取消报名」快捷入口（0020）。
 *
 * ## 这条用例钉住的行为
 *
 * 1. **可取消的报名项显示「取消报名」**（未开始 + pending/confirmed）；
 * 2. 点击 ⇒ **二次确认**弹窗（文案与「取消活动」区分：只取消自己的报名）；
 * 3. 确认 ⇒ 取消成功 ⇒ **该项从「我参与的」列表消失**（0015 的口径）；
 * 4. **已开始的报名项不显示**该入口（点了必定被拒）；
 * 5. 确认框里点「再想想」⇒ **不发任何取消请求**（用户反悔了）。
 *
 * ⚠️ **时间一律相对「现在」**（「几秒后开始、等到开始之后」）——
 * 写死日期的用例到了那天就废了。
 */
const API_URL = process.env.E2E_API_URL ?? "http://localhost:3000/api/v1";

const HOST_CODE = "dev-wechat-code-c15-host";
const GUEST_CODE = "dev-wechat-code-c15-guest";
const GUEST2_CODE = "dev-wechat-code-c15-guest2";

interface LoginResult {
  accessToken: string;
  user: { id: string; nickname: string };
}

/** 用开发码登录（拿令牌 + 用户）。 */
async function loginAs(code: string): Promise<LoginResult> {
  const apiContext = await playwrightRequest.newContext();
  try {
    const res = await apiContext.post(`${API_URL}/auth/login/wechat`, {
      data: { code },
    });
    expect(res.ok()).toBeTruthy();
    return (await res.json()) as LoginResult;
  } finally {
    await apiContext.dispose();
  }
}

/** 造一个活动（host = 传进来的那个账号）。 */
async function createActivity(
  accessToken: string,
  options: { title: string; startsInMs?: number },
): Promise<string> {
  const apiContext = await playwrightRequest.newContext();
  try {
    const scheduledAt = new Date(
      Date.now() + (options.startsInMs ?? 5 * 86_400_000),
    );
    const res = await apiContext.post(`${API_URL}/activities`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      data: {
        title: options.title,
        description: "C15 用例的活动",
        category: "sports",
        tags: ["羽毛球"],
        city: "上海",
        district: "浦东",
        address: "测试地址 815 号",
        meetingFeature: "穿灰色外套",
        hostContactPhone: "13800138555",
        scheduledAt: scheduledAt.toISOString(),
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

/** 报名（**紧急联系人必填**，缺了会被 422 `EMERGENCY_CONTACT_REQUIRED` 先拦掉）。 */
async function enroll(accessToken: string, activityId: string): Promise<void> {
  const apiContext = await playwrightRequest.newContext();
  try {
    const res = await apiContext.post(
      `${API_URL}/enrollments/activities/${activityId}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        data: {
          agreementAccepted: true,
          emergencyContactName: "C15 测试联系人",
          emergencyContactPhone: "13800138566",
        },
      },
    );
    expect(res.ok()).toBeTruthy();
  } finally {
    await apiContext.dispose();
  }
}

/**
 * 把某个账号的会话注入页面（token + profile 都进 localStorage）。
 *
 * ⚠️ **profile 必须以「对象」存**（`{type:"object",data:<对象>}`）——
 * `uni.getStorageSync` 会把 `{type,data}` 解包；存成字符串 ⇒
 * `store.profile?.id` 恒为 `undefined`。
 */
async function injectSession(page: Page, session: LoginResult): Promise<void> {
  await page.addInitScript(
    ({ t, u }) => {
      localStorage.setItem(
        "cb_token",
        JSON.stringify({ type: "string", data: t }),
      );
      localStorage.setItem(
        "cb_profile",
        JSON.stringify({ type: "object", data: u }),
      );
    },
    { t: session.accessToken, u: session.user },
  );
}

test.describe("C15 「我参与的」列表里的取消报名入口", () => {
  test.setTimeout(120_000);

  test("未开始的报名项显示「取消报名」→ 二次确认 → 取消成功后该项从列表消失", async ({
    page,
  }) => {
    const host = await loginAs(HOST_CODE);
    const guest = await loginAs(GUEST2_CODE);
    const title = `e2e C15 可取消的局 ${Date.now()}`;
    const activityId = await createActivity(host.accessToken, { title });
    await enroll(guest.accessToken, activityId);

    await injectSession(page, guest);
    // ⚠️ **必须带 `#`** —— H5 是 hash 路由。
    await page.goto("/#/pages/profile/index");

    // ① 可取消的报名项显示「取消报名」（**小号危险文字按钮**）
    const row = page.locator(".list-item").filter({ hasText: title });
    await expect(row).toBeVisible({ timeout: 30_000 });
    const cancelEntry = row.locator(".list-item__action");
    await expect(cancelEntry).toBeVisible({ timeout: 30_000 });
    await expect(cancelEntry).toHaveText("取消报名");

    // ② 点击 ⇒ **二次确认**弹窗（且与「取消活动」区分：说清只取消报名）
    await cancelEntry.click();
    const confirm = page.getByText("确认取消", { exact: true });
    await expect(confirm).toBeVisible({ timeout: 10_000 });
    await expect(
      page.getByText("不会取消整场活动", { exact: false }),
    ).toBeVisible({ timeout: 10_000 });

    // ③ 确认 ⇒ 取消成功 ⇒ **该项从「我参与的」列表消失**（0015 的口径）
    await confirm.click();
    await expect(row).toHaveCount(0, { timeout: 30_000 });
  });

  test("**已开始的报名项不显示**取消入口", async ({ page }) => {
    const host = await loginAs(HOST_CODE);
    const guest = await loginAs(GUEST_CODE);
    const title = `e2e C15 已开始的局 ${Date.now()}`;
    // 「几秒后开始」—— 等它真的开始（相对时间，不会过期）
    const activityId = await createActivity(host.accessToken, {
      title,
      startsInMs: 3_000,
    });
    await enroll(guest.accessToken, activityId);

    // 等到开始之后
    await new Promise((resolve) => setTimeout(resolve, 4_000));

    await injectSession(page, guest);
    await page.goto("/#/pages/profile/index");

    const row = page.locator(".list-item").filter({ hasText: title });
    await expect(row).toBeVisible({ timeout: 30_000 });
    await expect(row.locator(".list-item__action")).toHaveCount(0);
  });

  test("确认框里点「再想想」⇒ **不发取消请求**，列表项还在", async ({
    page,
  }) => {
    const host = await loginAs(HOST_CODE);
    const guest = await loginAs(GUEST2_CODE);
    const title = `e2e C15 反悔的局 ${Date.now()}`;
    const activityId = await createActivity(host.accessToken, { title });
    await enroll(guest.accessToken, activityId);

    await injectSession(page, guest);

    // 数一下**取消请求**（DELETE）—— 用户点了「再想想」就不该有
    let deleteCalls = 0;
    await page.route(
      (url) => url.pathname.includes("/enrollments/activities/"),
      async (route) => {
        if (route.request().method() === "DELETE") deleteCalls++;
        await route.fallback();
      },
    );

    await page.goto("/#/pages/profile/index");
    const row = page.locator(".list-item").filter({ hasText: title });
    await expect(row).toBeVisible({ timeout: 30_000 });

    await row.locator(".list-item__action").click();
    const giveUp = page.getByText("再想想", { exact: true });
    await expect(giveUp).toBeVisible({ timeout: 10_000 });
    await giveUp.click();

    // ① 没发取消请求
    await page.waitForTimeout(1500);
    expect(deleteCalls, "点了「再想想」不该发取消请求").toBe(0);
    // ② 列表项还在
    await expect(row).toBeVisible({ timeout: 10_000 });
  });
});
