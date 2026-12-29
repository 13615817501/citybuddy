import { expect, test, request as playwrightRequest } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * C10 **发起人不能报名自己的活动**（2026-12-22 修）。
 *
 * ## 修的是什么
 *
 * 后端 `enroll()` **没有**「报名人 ≠ 发起人」的校验，前端详情页的报名按钮
 * 也**只判断**「已登录 / 已报名」⇒ **团长可以报名自己的局**：
 * 自己占掉一个名额，报名表、履约统计、「还差几人成行」全被污染。
 *
 * ## 这条用例钉住的行为
 *
 * 1. **host 进自己的活动详情** ⇒ 没有报名按钮（CTA 显示「这是你发起的活动」）、
 *    报名表单不渲染、**举报入口也不出现**（不能举报自己）；
 * 2. **host 直接调报名接口** ⇒ **409 `HOST_CANNOT_ENROLL_SELF`**（后端是准的）；
 * 3. **普通用户**报名别人的活动 ⇒ 正常成功（这条防「把所有人都挡在门外」）。
 */
const API_URL = process.env.E2E_API_URL ?? "http://localhost:3000/api/v1";

const HOST_CODE = "dev-wechat-code-c10-host";
const GUEST_CODE = "dev-wechat-code-c10-guest";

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
        description: "C10 用例的活动",
        category: "sports",
        tags: ["羽毛球"],
        city: "上海",
        district: "浦东",
        address: "测试地址 400 号",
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

/**
 * 把某个账号的会话注入页面（token + profile 都进 localStorage）。
 *
 * ⚠️ **profile 必须以「对象」存**（`{type:"object",data:<对象>}`）——
 * `uni.getStorageSync` 会把 `{type,data}` **解包**，`store.profile` 拿到的
 * 才是对象；存成 `{type:"string",data:"<json 字符串>"}` ⇒ 拿到的是**字符串**
 * ⇒ `store.profile?.id` 恒为 `undefined` ⇒ 「我是不是 host」「我是不是已报名」
 * 这类判断**全部失效**（2026-12-22 实测）。
 * ⚠️ 仓库里 `tests/e2e/helpers.ts` 的 `ciLogin` 目前仍是**字符串**注入
 * （既有缺陷，本轮不动它 —— 改了会波及其它用例的行为）。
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

test.describe("C10 发起人不能报名自己的活动", () => {
  // ⚠️ 给足时间：H5 是 vite dev server（按需编译，首次加载要现编译）。
  test.setTimeout(120_000);

  test("host 进自己的活动详情：没有报名入口，表单与举报入口都不出现", async ({
    page,
  }) => {
    const host = await loginAs(HOST_CODE);
    const activityId = await createActivity(
      host.accessToken,
      `e2e C10 host 的局 ${Date.now()}`,
    );

    await injectSession(page, host);
    await page.goto(`/#/pages/activity-detail/index?id=${activityId}`);
    await page.waitForTimeout(4000);

    // ① CTA 不是报名入口
    await expect(page.locator(".actionbar__cta-text")).toHaveText(
      "这是你发起的活动",
      { timeout: 20_000 },
    );
    // ② 报名表单（免责协议那块）**不渲染**
    await expect(page.locator(".agreement")).toHaveCount(0);
    // ③ 举报入口也不出现（不能举报自己）
    await expect(page.getByText("遇到骚扰？举报团长")).toHaveCount(0);
  });

  test("host 直接调报名接口 → 409 HOST_CANNOT_ENROLL_SELF", async ({
    page,
  }) => {
    const host = await loginAs(HOST_CODE);
    const activityId = await createActivity(
      host.accessToken,
      `e2e C10 host 自报名 ${Date.now()}`,
    );

    const apiContext = await playwrightRequest.newContext();
    try {
      const res = await apiContext.post(
        `${API_URL}/enrollments/activities/${activityId}`,
        {
          headers: { Authorization: `Bearer ${host.accessToken}` },
          data: {
            emergencyContactName: "测试联系人",
            emergencyContactPhone: "13800138000",
            agreementAccepted: true,
          },
        },
      );
      expect(res.status()).toBe(409);
      const body = (await res.json()) as { error: { code: string } };
      expect(body.error.code).toBe("HOST_CANNOT_ENROLL_SELF");
    } finally {
      await apiContext.dispose();
    }

    // 前端也不该发出这个请求（页面里根本没报名按钮）
    await injectSession(page, host);
    let enrollCalls = 0;
    await page.route(
      (url) => url.pathname.includes("/enrollments/activities/"),
      async (route) => {
        // ⚠️ **只数 POST**（报名）—— 同一个路径前缀下还有 GET（查名单）
        if (route.request().method() === "POST") enrollCalls++;
        await route.fallback();
      },
    );
    await page.goto(`/#/pages/activity-detail/index?id=${activityId}`);
    await page.waitForTimeout(3500);
    expect(enrollCalls, "host 的详情页不该发报名请求").toBe(0);
  });

  test("普通用户报名别人的活动 → 正常成功", async ({ page }) => {
    const host = await loginAs(HOST_CODE);
    const guest = await loginAs(GUEST_CODE);
    const activityId = await createActivity(
      host.accessToken,
      `e2e C10 别人的局 ${Date.now()}`,
    );

    // ① 接口层：普通用户报名成功
    const apiContext = await playwrightRequest.newContext();
    try {
      const res = await apiContext.post(
        `${API_URL}/enrollments/activities/${activityId}`,
        {
          headers: { Authorization: `Bearer ${guest.accessToken}` },
          data: {
            emergencyContactName: "测试联系人",
            emergencyContactPhone: "13800138000",
            agreementAccepted: true,
          },
        },
      );
      expect(res.status()).toBe(201);
    } finally {
      await apiContext.dispose();
    }

    // ② 页面层：普通用户看得到报名入口，且显示「你已报名该活动」
    await injectSession(page, guest);
    await page.goto(`/#/pages/activity-detail/index?id=${activityId}`);
    await page.waitForTimeout(4000);
    // ⚠️ 已报名这一态底栏显示的是**状态条**（不是灰色按钮 —— 0020 收口），
    //    所以断言落在 `.actionbar__status-text` 上；文案没变。
    await expect(page.locator(".actionbar__status-text")).toHaveText(
      "你已报名该活动",
      { timeout: 20_000 },
    );
    // 报名表单仍在（普通用户该填还得填）
    await expect(page.locator(".agreement").first()).toBeVisible();
  });
});
