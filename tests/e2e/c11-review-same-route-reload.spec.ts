import { expect, test, request as playwrightRequest } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * C11 **评价提交页：同标签页切活动（页面实例复用）**（2026-12-22 修 · 0017）。
 *
 * ## 修的是什么
 *
 * 评价提交页从 URL 里取 `activityId`（`#/pages/review/submit?activityId=xxx`）。
 * uni-app **H5** 的 hash 路由在「**同路由不同 query**」时**复用页面实例**、
 * **不重新触发 `onLoad`** ⇒ 页面停在**上一个活动**的参加者名单上。
 *
 * ⚠️ **比详情页更危险**：评价**提交**用的也是 `activityId.value`
 * ⇒ 不清不改，那个 id 还是上一个 ⇒ **评价会提交到上一个活动去**。
 *
 * ## 这条用例钉住的行为
 *
 * 在**同一个 page** 上先打开活动 A 的评价页，再 `page.goto()` 到活动 B
 * （**只有 hash 的 query 不同 ⇒ 不会重新加载文档** —— 这正是真实场景）。
 * 断言页面显示的是 **B** 的标题与 **B 的**参加者，且**不残留** A 的内容。
 *
 * ⚠️ **不许用 `page.reload()`** —— 那会重新加载文档、重建页面实例，
 * 恰好把「实例复用」这个 bug 掩盖掉，让用例「假绿」。
 */
const API_URL = process.env.E2E_API_URL ?? "http://localhost:3000/api/v1";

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
  title: string,
): Promise<string> {
  const apiContext = await playwrightRequest.newContext();
  try {
    const future = new Date();
    future.setDate(future.getDate() + 5);
    const res = await apiContext.post(`${API_URL}/activities`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      data: {
        title,
        description: "C11 评价页用例的活动",
        category: "sports",
        tags: ["羽毛球"],
        city: "上海",
        district: "浦东",
        address: "测试地址 700 号",
        meetingFeature: "穿橙色外套",
        hostContactPhone: "13800138222",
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

/** 报名（**紧急联系人必填**，缺了会被 422 先拦掉）。 */
async function enroll(accessToken: string, activityId: string): Promise<void> {
  const apiContext = await playwrightRequest.newContext();
  try {
    const res = await apiContext.post(
      `${API_URL}/enrollments/activities/${activityId}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        data: {
          agreementAccepted: true,
          emergencyContactName: "C11 评价页测试联系人",
          emergencyContactPhone: "13800138998",
        },
      },
    );
    expect(res.ok()).toBeTruthy();
  } finally {
    await apiContext.dispose();
  }
}

/** 把某个账号的会话注入页面（token + profile 都进 localStorage）。 */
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

test.describe("C11 评价提交页同标签页切活动（实例复用）", () => {
  // ⚠️ 给足时间：H5 是 vite dev server（按需编译，首次加载要现编译）。
  test.setTimeout(120_000);

  test("同一标签页从 A 切到 B：显示 B 的标题与 B 的参加者，不残留 A", async ({
    page,
  }) => {
    const host = await loginAs("dev-wechat-code-c11-review-host");
    // ⚠️ 标题**不能带「联系方式」这类词** —— 内容合规层会把引流词拦掉。
    const titleA = `e2e C11 评价甲 ${Date.now()}`;
    const titleB = `e2e C11 评价乙 ${Date.now()}`;
    const idA = await createActivity(host.accessToken, titleA);
    const idB = await createActivity(host.accessToken, titleB);

    // 两个活动各有一个**不同的**参加者 ⇒ 名单能分辨出是 A 还是 B。
    const guestA = await loginAs("dev-wechat-code-c11-review-guest-a");
    const guestB = await loginAs("dev-wechat-code-c11-review-guest-b");
    await enroll(guestA.accessToken, idA);
    await enroll(guestB.accessToken, idB);

    // 以团长身份进（评价页是团长给参加者打分用的）。
    await injectSession(page, host);
    await page.goto(`/#/pages/review/submit?activityId=${idA}`);
    await expect(page.locator(".activity-info__title")).toHaveText(titleA, {
      timeout: 30_000,
    });
    await expect(page.locator(".review-card__name")).toHaveText(
      guestA.user.nickname,
      { timeout: 30_000 },
    );

    // ⚠️ 同一个 page、只改 hash 的 query 切到 B —— **不重新加载文档**。
    await page.goto(`/#/pages/review/submit?activityId=${idB}`);

    // 修复后：页面重载成 B 的标题与 **B 的**参加者。
    await expect(page.locator(".activity-info__title")).toHaveText(titleB, {
      timeout: 30_000,
    });
    await expect(page.locator(".review-card__name")).toHaveText(
      guestB.user.nickname,
      { timeout: 30_000 },
    );
    // ⚠️ 核心断言：**A 的标题与参加者都不能再出现**。
    await expect(page.locator(".activity-info__title")).not.toHaveText(titleA);
    await expect(page.locator(".review-card__name")).not.toHaveText(
      guestA.user.nickname,
    );
  });
});
