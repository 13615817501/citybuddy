import { expect, test, request as playwrightRequest } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * C14 **取消报名**（0020）。
 *
 * 钉住的行为：
 *  1. 报名 → 取消 → **名额释放** → 另一个用户能占这个名额；
 *  2. 满员活动因取消**回到可报名**（`FULL → OPEN`）；
 *  3. **活动开始后不可取消**（含恰好开始时刻）→ 422 `ENROLLMENT_CANCEL_CLOSED`；
 *  4. **重复取消是幂等的** → 409 `ENROLLMENT_CANCELLED`，**名额不变**；
 *  5. 未报名就取消 → 404 `ENROLLMENT_NOT_FOUND`；
 *  6. 取消后**名单里不再有本人**；
 *  7. 页面层：详情页有「取消报名」入口 → **二次确认** → 取消后回到「可报名」；
 *     活动开始后**不显示**该入口。
 *
 * ⚠️ **时间一律相对「现在」**（写死的日期会过期 —— 那是踩过的坑）：
 * 「开始后不可取消」用的是「几秒后开始、等到开始之后」，
 * 而不是某个固定日期 —— 到那天这个用例就废了。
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
  options: {
    title: string;
    capacity?: number;
    /** 距离开始还有多少毫秒（默认 5 天） */
    startsInMs?: number;
  },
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
        description: "C14 用例的活动",
        category: "sports",
        tags: ["羽毛球"],
        city: "上海",
        district: "浦东",
        address: "测试地址 400 号",
        meetingFeature: "穿蓝色外套",
        hostContactPhone: "13800138000",
        scheduledAt: scheduledAt.toISOString(),
        durationMinutes: 120,
        capacity: options.capacity ?? 8,
      },
    });
    expect(res.ok()).toBeTruthy();
    return ((await res.json()) as { id: string }).id;
  } finally {
    await apiContext.dispose();
  }
}

/** 报名。 */
async function enroll(
  accessToken: string,
  activityId: string,
): Promise<{ status: number; body: { error?: { code?: string } } }> {
  const apiContext = await playwrightRequest.newContext();
  try {
    const res = await apiContext.post(
      `${API_URL}/enrollments/activities/${activityId}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        data: {
          emergencyContactName: "测试联系人",
          emergencyContactPhone: "13800138000",
          agreementAccepted: true,
        },
      },
    );
    const body = (await res.json()) as { error?: { code?: string } };
    return { status: res.status(), body };
  } finally {
    await apiContext.dispose();
  }
}

/** 取消报名。 */
async function cancel(
  accessToken: string,
  activityId: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const apiContext = await playwrightRequest.newContext();
  try {
    const res = await apiContext.delete(
      `${API_URL}/enrollments/activities/${activityId}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    const body = (await res.json()) as Record<string, unknown>;
    return { status: res.status(), body };
  } finally {
    await apiContext.dispose();
  }
}

/**
 * 读活动详情（人数 / 状态）。
 *
 * ⚠️ **必须带令牌** —— `GET /activities/{id}` 不是公开接口（401），
 * 不带 token 会拿到 401 而不是活动数据。
 */
async function getActivity(
  accessToken: string,
  activityId: string,
): Promise<{ enrolledCount: number; status: string; capacity: number }> {
  const apiContext = await playwrightRequest.newContext();
  try {
    const res = await apiContext.get(`${API_URL}/activities/${activityId}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(res.ok()).toBeTruthy();
    const body = (await res.json()) as {
      enrolledCount: number;
      status: string;
      capacity: number;
    };
    return body;
  } finally {
    await apiContext.dispose();
  }
}

/** 读报名名单。 */
async function listParticipants(
  accessToken: string,
  activityId: string,
): Promise<Array<{ userId: string; status: string }>> {
  const apiContext = await playwrightRequest.newContext();
  try {
    const res = await apiContext.get(
      `${API_URL}/enrollments/activities/${activityId}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    expect(res.ok()).toBeTruthy();
    return (await res.json()) as Array<{ userId: string; status: string }>;
  } finally {
    await apiContext.dispose();
  }
}

/**
 * 把某个账号的会话注入页面（token + profile 都进 localStorage）。
 *
 * ⚠️ **profile 必须以「对象」存**（`{type:"object",data:<对象>}`）——
 * `uni.getStorageSync` 会把 `{type,data}` 解包；存成字符串 ⇒
 * `store.profile?.id` 恒为 `undefined` ⇒「我是不是已报名」的判断全部失效
 * （见 `c10-host-cannot-enroll-self.spec.ts` 的同款说明）。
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

test.describe("C14 取消报名", () => {
  test.setTimeout(120_000);

  test("报名 → 取消 → 名额释放 → 另一个用户能占这个名额；名单里不再有本人", async () => {
    const host = await loginAs("dev-wechat-code-c14-release-host");
    const userA = await loginAs("dev-wechat-code-c14-release-a");
    const userB = await loginAs("dev-wechat-code-c14-release-b");
    const userC = await loginAs("dev-wechat-code-c14-release-c");

    const activityId = await createActivity(host.accessToken, {
      title: `e2e C14 名额释放 ${Date.now()}`,
      capacity: 3,
    });

    expect((await enroll(userA.accessToken, activityId)).status).toBe(201);
    expect((await enroll(userB.accessToken, activityId)).status).toBe(201);
    expect(
      (await getActivity(host.accessToken, activityId)).enrolledCount,
    ).toBe(2);

    // 取消 A
    const cancelled = await cancel(userA.accessToken, activityId);
    expect(cancelled.status).toBe(200);
    expect((cancelled.body as { status: string }).status).toBe("cancelled");

    // ① 名额释放了
    expect(
      (await getActivity(host.accessToken, activityId)).enrolledCount,
    ).toBe(1);

    // ② 名单里不再有 A
    const list = await listParticipants(host.accessToken, activityId);
    expect(list.map((p) => p.userId)).not.toContain(userA.user.id);
    expect(list.map((p) => p.userId)).toContain(userB.user.id);

    // ③ 释放出的名额能被 C 占用
    expect((await enroll(userC.accessToken, activityId)).status).toBe(201);
    expect(
      (await getActivity(host.accessToken, activityId)).enrolledCount,
    ).toBe(2);
  });

  test("满员活动因取消回到可报名（FULL → OPEN）", async () => {
    const host = await loginAs("dev-wechat-code-c14-full-host");
    const userA = await loginAs("dev-wechat-code-c14-full-a");
    const userB = await loginAs("dev-wechat-code-c14-full-b");
    const userC = await loginAs("dev-wechat-code-c14-full-c");
    const userD = await loginAs("dev-wechat-code-c14-full-d");

    const activityId = await createActivity(host.accessToken, {
      title: `e2e C14 满员回退 ${Date.now()}`,
      capacity: 3,
    });

    expect((await enroll(userA.accessToken, activityId)).status).toBe(201);
    expect((await enroll(userB.accessToken, activityId)).status).toBe(201);
    expect((await enroll(userC.accessToken, activityId)).status).toBe(201);

    const full = await getActivity(host.accessToken, activityId);
    expect(full.enrolledCount).toBe(3);
    expect(full.status).toBe("full");

    // 取消一人 ⇒ 回到可报名
    expect((await cancel(userA.accessToken, activityId)).status).toBe(200);
    const reopened = await getActivity(host.accessToken, activityId);
    expect(reopened.enrolledCount).toBe(2);
    expect(reopened.status).toBe("open");

    // 又能报名了
    expect((await enroll(userD.accessToken, activityId)).status).toBe(201);
  });

  test("活动开始后不可取消 → 422 ENROLLMENT_CANCEL_CLOSED，且名额不变", async () => {
    const host = await loginAs("dev-wechat-code-c14-closed-host");
    const user = await loginAs("dev-wechat-code-c14-closed-user");

    // 「几秒后开始」—— 等它真的开始（相对时间，不会过期）
    const activityId = await createActivity(host.accessToken, {
      title: `e2e C14 开始后 ${Date.now()}`,
      startsInMs: 3_000,
    });

    expect((await enroll(user.accessToken, activityId)).status).toBe(201);
    const before = await getActivity(host.accessToken, activityId);

    // 等到开始之后
    await new Promise((resolve) => setTimeout(resolve, 4_000));

    const rejected = await cancel(user.accessToken, activityId);
    expect(rejected.status).toBe(422);
    expect((rejected.body as { error: { code: string } }).error.code).toBe(
      "ENROLLMENT_CANCEL_CLOSED",
    );

    // 名额与报名状态都没变
    const after = await getActivity(host.accessToken, activityId);
    expect(after.enrolledCount).toBe(before.enrolledCount);
  });

  test("重复取消是幂等的 → 409 ENROLLMENT_CANCELLED，名额不变", async () => {
    const host = await loginAs("dev-wechat-code-c14-idem-host");
    const user = await loginAs("dev-wechat-code-c14-idem-user");

    const activityId = await createActivity(host.accessToken, {
      title: `e2e C14 幂等 ${Date.now()}`,
      capacity: 5,
    });

    expect((await enroll(user.accessToken, activityId)).status).toBe(201);
    expect((await cancel(user.accessToken, activityId)).status).toBe(200);
    const afterFirst = await getActivity(host.accessToken, activityId);

    const again = await cancel(user.accessToken, activityId);
    expect(again.status).toBe(409);
    expect((again.body as { error: { code: string } }).error.code).toBe(
      "ENROLLMENT_CANCELLED",
    );

    // **不重复释放名额**
    const afterSecond = await getActivity(host.accessToken, activityId);
    expect(afterSecond.enrolledCount).toBe(afterFirst.enrolledCount);
  });

  test("未报名就取消 → 404 ENROLLMENT_NOT_FOUND", async () => {
    const host = await loginAs("dev-wechat-code-c14-nf-host");
    const stranger = await loginAs("dev-wechat-code-c14-nf-stranger");

    const activityId = await createActivity(host.accessToken, {
      title: `e2e C14 未报名 ${Date.now()}`,
    });

    const rejected = await cancel(stranger.accessToken, activityId);
    expect(rejected.status).toBe(404);
    expect((rejected.body as { error: { code: string } }).error.code).toBe(
      "ENROLLMENT_NOT_FOUND",
    );
  });

  test("详情页：有「取消报名」入口 → 二次确认 → 取消后回到可报名", async ({
    page,
  }) => {
    const host = await loginAs("dev-wechat-code-c14-ui-host");
    const user = await loginAs("dev-wechat-code-c14-ui-user");

    const activityId = await createActivity(host.accessToken, {
      title: `e2e C14 页面取消 ${Date.now()}`,
      capacity: 5,
    });
    expect((await enroll(user.accessToken, activityId)).status).toBe(201);

    await injectSession(page, user);
    await page.goto(`/#/pages/activity-detail/index?id=${activityId}`);
    await page.waitForTimeout(4000);

    // ① 已报名 ⇒ 底栏是**状态条**「你已报名该活动」（不是灰色按钮），
    //    且内容流末尾**有**取消入口
    await expect(page.locator(".actionbar__status-text")).toHaveText(
      "你已报名该活动",
      { timeout: 20_000 },
    );
    // ⚠️ 取消入口在**内容流末尾**（不在固定底栏里）⇒ 不在首屏
    const cancelEntry = page.locator(".detail-cancel");
    await expect(cancelEntry).toBeVisible({ timeout: 20_000 });

    // ② 点它 ⇒ **二次确认**弹窗
    await cancelEntry.click();
    const confirm = page.getByText("确认取消", { exact: true });
    await expect(confirm).toBeVisible({ timeout: 10_000 });

    // ③ 确认 ⇒ 取消成功 ⇒ 回到「可报名」（这时底栏才回到**按钮**形态）
    await confirm.click();
    await expect(page.locator(".actionbar__cta-text")).toHaveText(
      "立即确认报名 (免费预约)",
      { timeout: 20_000 },
    );
    // 取消入口随之消失（名单里已没有本人）
    await expect(page.locator(".detail-cancel")).toHaveCount(0);

    // ④ 名额确实释放了
    expect(
      (await getActivity(host.accessToken, activityId)).enrolledCount,
    ).toBe(0);
  });

  test("详情页：活动开始后**不显示**取消入口", async ({ page }) => {
    const host = await loginAs("dev-wechat-code-c14-ui2-host");
    const user = await loginAs("dev-wechat-code-c14-ui2-user");

    const activityId = await createActivity(host.accessToken, {
      title: `e2e C14 开始后无入口 ${Date.now()}`,
      startsInMs: 3_000,
    });
    expect((await enroll(user.accessToken, activityId)).status).toBe(201);

    // 等到开始之后
    await new Promise((resolve) => setTimeout(resolve, 4_000));

    await injectSession(page, user);
    await page.goto(`/#/pages/activity-detail/index?id=${activityId}`);
    await page.waitForTimeout(4000);

    await expect(page.locator(".detail-cancel")).toHaveCount(0);
  });
});
