import { expect, test, request as playwrightRequest } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * C12 个人中心「我参与的」显示活动标题并可点进详情（2026-12-26 · 0015）。
 *
 * ## 修的是什么
 *
 * 个人中心「我参与的」那一栏，每一行渲染成
 *
 * ```
 * 活动 728185bc...        ← 活动 id 的前 8 位
 * pending                 ← 英文状态枚举直出
 * ```
 *
 * —— 用户**看不出是哪个局**，也**点不进去**（列表项没有 click handler）。
 *
 * 根因：`GET /enrollments/mine` 返回的 `EnrollmentDto` **只有 `activityId`，
 * 没有活动标题** ⇒ 前端拿不到标题，只能渲染 id 前 8 位。
 *
 * ## 这条用例钉住的行为
 *
 * 1. 「我参与的」显示**活动标题**，**不出现** id 前 8 位；
 * 2. 报名状态显示**中文**，**不出现**英文枚举；
 * 3. 列表项**整行可点击** ⇒ 点进去落到**那个活动**的详情页。
 */
const API_URL = process.env.E2E_API_URL ?? "http://localhost:3000/api/v1";

const HOST_CODE = "dev-wechat-code-c12-host";
const GUEST_CODE = "dev-wechat-code-c12-guest";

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
        description: "C12 用例的活动",
        category: "sports",
        tags: ["羽毛球"],
        city: "上海",
        district: "浦东",
        address: "测试地址 800 号",
        meetingFeature: "穿紫色外套",
        hostContactPhone: "13800138333",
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
          emergencyContactName: "C12 测试联系人",
          emergencyContactPhone: "13800138997",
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
 * `uni.getStorageSync` 会把 `{type,data}` **解包**，存成字符串 ⇒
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

test.describe("C12 个人中心「我参与的」显示活动标题并可点进详情", () => {
  // ⚠️ 给足时间：H5 是 vite dev server（按需编译，首次加载要现编译）。
  test.setTimeout(120_000);

  test("显示活动标题 + 中文状态，**不出现** id 前 8 位；点进去落到那个活动的详情页", async ({
    page,
  }) => {
    const host = await loginAs(HOST_CODE);
    // ⚠️ 标题**不能带「联系方式」这类词** —— 内容合规层会把引流词拦掉。
    const title = `e2e C12 我参与的局 ${Date.now()}`;
    const activityId = await createActivity(host.accessToken, title);

    const guest = await loginAs(GUEST_CODE);
    await enroll(guest.accessToken, activityId);

    await injectSession(page, guest);
    // ⚠️ **必须带 `#`** —— H5 是 hash 路由（`manifest.json` 的 `router.mode = "hash"`）。
    await page.goto("/#/pages/profile/index");

    // ① 显示**活动标题**
    const titleEl = page.locator(".list-item__title", { hasText: title });
    await expect(titleEl).toBeVisible({ timeout: 30_000 });

    // ② **不出现** id 前 8 位（那是要修掉的毛刺）
    const idPrefix = activityId.slice(0, 8);
    await expect(
      page.locator(".list-item__title", { hasText: idPrefix }),
    ).toHaveCount(0);
    await expect(page.getByText(idPrefix)).toHaveCount(0);

    /**
     * ③ 状态是**中文**，不是英文枚举直出。
     *
     * ⚠️ **断言必须落在「本活动那一行」上** ——
     * 开发码账号是**固定**的 ⇒ 反复跑本用例会在「我参与的」里**攒下多行**，
     * 按状态筛选会命中多行（strict mode violation）。
     */
    const row = page.locator(".list-item").filter({ hasText: title });
    await expect(row.locator(".list-item__status")).toContainText("待确认", {
      timeout: 30_000,
    });
    await expect(page.getByText("pending", { exact: true })).toHaveCount(0);

    // ④ 整行可点击 ⇒ 落到**那个活动**的详情页
    await titleEl.click();
    await page.waitForURL(/activity-detail/, { timeout: 30_000 });
    expect(page.url()).toContain(`id=${activityId}`);
    await expect(page.locator(".hero__title")).toHaveText(title, {
      timeout: 30_000,
    });
  });
});
