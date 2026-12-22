import { expect, test, request as playwrightRequest } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * C11 **同路由不同 query 时页面实例复用、onLoad 不再触发**（2026-12-22 修）。
 *
 * ## 修的是什么
 *
 * uni-app **H5** 的 hash 路由在「**同路由不同 query**」时会**复用页面实例**，
 * 不重新触发 `onLoad`。活动详情页在**同一个标签页**里从活动 A 切到活动 B 时，
 * 页面显示的还是 A的内容（标题、名单、**团长手机号**）。
 *
 * ⚠️ **这是信息泄漏**：用户以为自己在看 B，却会按 A 的号码去联系 B 的团长。
 *
 * ## 这条用例钉住的行为
 *
 * 在**同一个 page** 上先访问活动 A、再 `page.goto()` 到活动 B
 * （**只有 hash 的 query 不同 ⇒ 不会重新加载文档** —— 这正是真实场景，
 * 用户在同标签页从分享链接切到 B）。
 * 断言页面最终显示的是 **B** 的标题，且**不残留** A 的任何内容。
 *
 * ⚠️ **不许用 `page.reload()`** —— 那会重新加载文档、重建页面实例，
 * 恰好把「实例复用」这个 bug 掩盖掉，让用例「假绿」。
 *
 * ## 为什么造两个活动而不是用种子
 *
 * 需要**标题可分辨**的两个活动（A、B），并且 A 要带团长联系方式
 * —— 这样能断言「A 的手机号不会残留到 B 页面上」。
 */
const API_URL = process.env.E2E_API_URL ?? "http://localhost:3000/api/v1";

/** 测试用团长手机号 —— A 活动用它，用来断言「A 的号码不残留到 B」。 */
const HOST_PHONE_A = "13800138001";
/** B 活动也留一个手机号（不同）→ 断言最终显示的是 B 的号码。 */
const HOST_PHONE_B = "13800138002";

/** 登录拿令牌（开发码；同一后缀恒定映射到同一账号 ⇒ 重复跑幂等）。 */
async function loginAs(
  code: string,
): Promise<{ accessToken: string; user: { id: string; nickname: string } }> {
  const apiContext = await playwrightRequest.newContext();
  try {
    const res = await apiContext.post(`${API_URL}/auth/login/wechat`, {
      data: { code },
    });
    expect(res.ok()).toBeTruthy();
    const body = (await res.json()) as {
      accessToken: string;
      user: { id: string; nickname: string };
    };
    return body;
  } finally {
    await apiContext.dispose();
  }
}

/** 新建一个**带团长联系方式**的活动（host = 传进来的那个账号）。 */
async function createActivity(
  accessToken: string,
  title: string,
  phone: string,
): Promise<string> {
  const apiContext = await playwrightRequest.newContext();
  try {
    const future = new Date();
    future.setDate(future.getDate() + 5);
    const res = await apiContext.post(`${API_URL}/activities`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      data: {
        title,
        description: "C11 用例的活动",
        category: "sports",
        tags: ["羽毛球"],
        city: "上海",
        district: "浦东",
        address: "测试地址 500 号",
        meetingFeature: "穿绿色外套",
        hostContactPhone: phone,
        scheduledAt: future.toISOString(),
        durationMinutes: 120,
        capacity: 8,
      },
    });
    expect(res.ok()).toBeTruthy();
    const body = (await res.json()) as { id: string };
    return body.id;
  } finally {
    await apiContext.dispose();
  }
}

/**
 * 把某个账号的会话注入页面（token + profile 都进 localStorage）。
 *
 * ⚠️ **profile 必须以「对象」存**（`{type:"object",data:<对象>}`）——
 * `uni.getStorageSync` 会把 `{type,data}` **解包**（见 uni-h5 的 `parseValue`），
 * 存成字符串 ⇒ `store.profile?.id` 恒为 `undefined`。
 */
async function injectSession(
  page: Page,
  session: { accessToken: string; user: { id: string; nickname: string } },
): Promise<void> {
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

test.describe("C11 详情页同标签页切活动（实例复用）", () => {
  // ⚠️ 给足时间：H5 是 vite dev server（按需编译，首次加载要现编译）。
  test.setTimeout(120_000);

  test("同一标签页从 A 切到 B：显示 B 的标题/名单/团长联系方式，不残留 A", async ({
    page,
  }) => {
    const { accessToken: hostToken } = await loginAs(
      "dev-wechat-code-c11-host",
    );

    // ⚠️ 标题**不能带「联系方式」这类词** —— 内容合规层会把引流词拦掉
    // （实测 422 `MODERATION_REJECTED`）。
    const titleA = `e2e C11 活动甲 ${Date.now()}`;
    const titleB = `e2e C11 活动乙 ${Date.now()}`;
    const idA = await createActivity(hostToken, titleA, HOST_PHONE_A);
    const idB = await createActivity(hostToken, titleB, HOST_PHONE_B);

    // 用一个**已报名**两个活动的账号（能看到团长联系方式）。
    const guestSession = await loginAs("dev-wechat-code-c11-guest");
    const guestToken = guestSession.accessToken;
    const apiContext = await playwrightRequest.newContext();
    try {
      for (const id of [idA, idB]) {
        const enrollRes = await apiContext.post(
          `${API_URL}/enrollments/activities/${id}`,
          {
            headers: { Authorization: `Bearer ${guestToken}` },
            // ⚠️ **紧急联系人必填**（要么两个都填、要么都不填）——
            // 缺了会被 422 `EMERGENCY_CONTACT_REQUIRED` 先拦掉。
            data: {
              agreementAccepted: true,
              emergencyContactName: "C11 测试联系人",
              emergencyContactPhone: "13800138999",
            },
          },
        );
        expect(enrollRes.ok()).toBeTruthy();
      }
    } finally {
      await apiContext.dispose();
    }

    // 用已报名者打开 A —— 能看到 A 的团长手机号。
    await injectSession(page, guestSession);
    await page.goto(`/#/pages/activity-detail/index?id=${idA}`);
    await expect(page.locator(".hero__title")).toHaveText(titleA, {
      timeout: 30_000,
    });
    await expect(page.locator(".contact__phone")).toHaveText(HOST_PHONE_A, {
      timeout: 30_000,
    });

    // ⚠️ 同一个 page、只改 hash 的 query 切到 B —— **不重新加载文档**。
    await page.goto(`/#/pages/activity-detail/index?id=${idB}`);

    // 修复后：页面重载成 B 的标题、**并显示 B 自己的团长手机号**。
    await expect(page.locator(".hero__title")).toHaveText(titleB, {
      timeout: 30_000,
    });
    await expect(page.locator(".contact__phone")).toHaveText(HOST_PHONE_B, {
      timeout: 30_000,
    });
    // ⚠️ 核心断言：**A 的标题与手机号都不能再出现**（信息泄漏红线）。
    await expect(page.locator(".hero__title")).not.toHaveText(titleA);
    await expect(page.locator(".contact__phone")).not.toHaveText(HOST_PHONE_A);
  });
});
