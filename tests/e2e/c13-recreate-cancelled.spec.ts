import { expect, test, request as playwrightRequest } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * C13 「取消活动后可以再次发起」（2026-12-27 · 0019）。
 *
 * ## 修的是什么
 *
 * 团长取消一个活动之后，「我发起的」里**再也找不到它** ——
 * 后端 `findHostedByMe` 带 `status: { not: "CANCELLED" }`，
 * `c-end-profile` 的规格也明写「不含已取消」⇒
 * 取消后**刷新一次**，那一行就**凭空消失**（像被系统删了）。
 *
 * ⇒ 现在：已取消的活动**保留在列表里**（状态「已取消」），
 * 给一条「**重新发起**」的出路 ⇒ 跳发局页**预填**没变的字段、
 * **新建**一个活动（新 id、空名单），**原活动仍已取消**。
 *
 * ## 这条用例钉住的行为
 *
 * 1. **取消后刷新列表** ⇒ 该项**仍在**、状态「已取消」、
 *    **没有**「取消活动」入口、有「**重新发起**」；
 * 2. 点「重新发起」⇒ 发局页**预填了**没变的字段、
 *    **时间是空的**（强制重选）、**手机号是空的**（回填不了）、
 *    并有一句「创建**新的**活动」的提示；
 * 3. 补齐手机号与时间后提交 ⇒ **新活动**（新 id、名单为空），
 *    **原活动仍已取消**。
 */
const API_URL = process.env.E2E_API_URL ?? "http://localhost:3000/api/v1";

/**
 * ⚠️ **每个用例一个自己的开发码** ——
 * 同一个开发码**并发登录**会撞上 `prisma.user.upsert()` 的唯一约束竞争
 * （实测 500：`Invalid prisma.user.upsert() invocation`）
 * ⇒ 并行跑的用例**不能**共用一个码。
 */
const HOST_CODES = {
  t1: "dev-wechat-code-c13-t1-host",
  t2: "dev-wechat-code-c13-t2-host",
  t3: "dev-wechat-code-c13-t3-host",
};

interface LoginResult {
  accessToken: string;
  user: { id: string; nickname: string };
}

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

/**
 * 造一个**我发起的、未开始**的活动。
 *
 * ⚠️ 标题别带「联系方式」这类词 —— 内容合规层会把它当**引流行为**拦掉
 * （422 `MODERATION_REJECTED`）。
 */
async function createHostedActivity(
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
        description: "C13 用例的活动",
        category: "sports",
        tags: ["羽毛球"],
        city: "上海",
        district: "浦东",
        address: "测试地址 900 号",
        meetingFeature: "穿黑色外套",
        hostContactPhone: "13800138077",
        // ⚠️ **费用模式用「免费」** —— 「AA」模式**必须**填金额，
        // 而预填的金额为空 ⇒ 发局页的费用校验会**拦住提交**（按钮禁用）。
        feeMode: "free",
        scheduledAt: future.toISOString(),
        durationMinutes: 90,
        capacity: 7,
      },
    });
    expect(res.ok()).toBeTruthy();
    return ((await res.json()) as { id: string }).id;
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

/** 打开个人中心的「我发起的」tab。 */
async function openHostedTab(page: Page): Promise<void> {
  await page.goto("/#/pages/profile/index");
  await page.waitForTimeout(2500);
  await page.getByText("我发起的").click();
  await page.waitForTimeout(800);
}

/**
 * 在日期选择器里选一个**将来**、且**与当前值不同**的日期。
 *
 * ⚠️ **H5 的 `<picker mode="date">` 是 uni 自己画的滚动选择器**：
 * 页面上有**三个** `.uni-picker-container`（日期 / 开始时刻 / 结束时刻各一个），
 * 只有一个是**可见**的；可见的那个里是**年份列**（`.uni-picker-item`）。
 * ⚠️ **必须选一个和当前值不同的年份** —— uni 的 picker **只在值变了**时
 * 才派发 change ⇒ 选同一个年份不会触发「用户重新选过时间」。
 * ⚠️ 选**年份**就够了 —— 月/日沿用当前值的月/日，年份往后推 ⇒ 必然在未来。
 */
async function pickDifferentFutureDate(page: Page): Promise<void> {
  const targetYear = new Date().getFullYear() + 3;
  const targetDate = `${targetYear}-03-15`;

  /**
   * ⚠️ **H5 的日期选择器有两种形态**（实测都出现过）：
   * ① **自定义滚动面板**（`.uni-picker-container` 可见，里面是年份列）；
   * ② **原生输入框**（picker 里的 `<input>`，类型 date）。
   * ⇒ 两条路都试：先点开，再看是哪种。
   */
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const picker = page.locator("uni-picker").first();
    await picker.scrollIntoViewIfNeeded();
    await picker
      .locator(".dt__row")
      .click({ force: true, timeout: 8000 })
      .catch(() => {});
    await page.waitForTimeout(700);

    // ② 形态二：原生日期输入框 —— **直接填**最省事
    const native = page.locator("uni-picker input").first();
    if (await native.count()) {
      await native.fill(targetDate, { timeout: 8000 });
      // ⚠️ **必须再派发一次 change / input** ——
      // `fill()` 只改 DOM 的 value，**不会**触发 uni-app picker 的监听
      // ⇒ 页面的 `date` / `dateTouched` 都不会变（实测：填了但按钮还是禁用）。
      await native.dispatchEvent("change");
      await native.dispatchEvent("input");
      await page.waitForTimeout(500);
      return;
    }

    // ③ 形态一：自定义面板 —— 点年份 → 「完成」
    const done = await page.evaluate((year) => {
      const containers = Array.from(
        document.querySelectorAll(".uni-picker-container"),
      );
      const visible = containers.find(
        (c) => getComputedStyle(c).display !== "none",
      );
      if (!visible) return "no-panel";
      const item = Array.from(
        visible.querySelectorAll(".uni-picker-item"),
      ).find((el) => el.textContent?.trim() === year);
      if (!item) return "no-item";
      item.scrollIntoView();
      (item as HTMLElement).click();
      const btn = visible.querySelector(".uni-picker-action-confirm");
      (btn as HTMLElement | null)?.click();
      return "ok";
    }, String(targetYear));
    if (done === "ok") {
      await page.waitForTimeout(600);
      return;
    }
  }
  expect(false, "日期选择器既没有原生输入框、面板也打不开 —— 选不了时间").toBe(
    true,
  );
}

test.describe("C13 取消活动后可以再次发起", () => {
  // ⚠️ 给足时间：H5 是 vite dev server（按需编译，首次加载要现编译）。
  test.setTimeout(180_000);

  test("取消后刷新列表：该项仍在、状态「已取消」、没有「取消活动」、有「重新发起」", async ({
    page,
  }) => {
    const host = await loginAs(HOST_CODES.t1);
    const title = `e2e C13 已取消的局 ${Date.now()}`;
    // ⚠️ 这个用例不校验活动 id（只看列表里的那一行）⇒ 不接收返回值
    await createHostedActivity(host.accessToken, title);

    await injectSession(page, host);
    await openHostedTab(page);

    const item = page.locator(".list-item", { hasText: title });
    await expect(item).toBeVisible({ timeout: 20_000 });

    // ① 取消（点「取消活动」→ 二次确认）
    await item.locator(".list-item__action--danger").click();
    const confirm = page.getByText("确认取消", { exact: true });
    await expect(confirm).toBeVisible({ timeout: 15_000 });
    await confirm.click();
    await expect(page.getByText("已取消").first()).toBeVisible({
      timeout: 20_000,
    });

    // ② ⚠️ **刷新列表** —— 这一步才是本用例的核心
    await openHostedTab(page);

    const afterReload = page.locator(".list-item", { hasText: title });
    // ⚠️ **这一项必须还在** —— 之前后端过滤掉了已取消的 ⇒ 它会**凭空消失**
    await expect(afterReload).toBeVisible({ timeout: 20_000 });
    // 状态是「已取消」
    // ⚠️ **按类名定位**，别用 `getByText("已取消")` ——
    // uni-app 把文字包在 `<uni-text><span>` 里 ⇒ 一个词命中**两个**节点
    // （strict mode violation）。
    await expect(afterReload.locator(".list-item__status")).toContainText(
      "已取消",
      { timeout: 20_000 },
    );
    // **没有**「取消活动」入口了（不能重复取消）
    await expect(afterReload.locator(".list-item__action--danger")).toHaveCount(
      0,
    );
    // 有「重新发起」
    await expect(afterReload.locator(".list-item__action")).toHaveText(
      "重新发起",
      { timeout: 20_000 },
    );
  });

  test("「重新发起」⇒ 发局页预填没变的字段；时间是空的、手机号是空的，并说明会创建新活动", async ({
    page,
  }) => {
    const host = await loginAs(HOST_CODES.t2);
    const title = `e2e C13 预填源 ${Date.now()}`;
    const activityId = await createHostedActivity(host.accessToken, title);

    await injectSession(page, host);
    await openHostedTab(page);

    // 取消它 ⇒ 才会有「重新发起」
    const item = page.locator(".list-item", { hasText: title });
    await expect(item).toBeVisible({ timeout: 20_000 });
    await item.locator(".list-item__action--danger").click();
    const confirm = page.getByText("确认取消", { exact: true });
    await expect(confirm).toBeVisible({ timeout: 15_000 });
    await confirm.click();
    await expect(page.getByText("已取消").first()).toBeVisible({
      timeout: 20_000,
    });

    // 点「重新发起」⇒ 落到发局页（URL 带 from=）
    // ⚠️ **点那个 view，不要点里面的文字** ——
    // uni-app 把文字包在 <uni-text><span> 里，点文字会被外层盖住
    // （Playwright 报 "intercepts pointer events"）。
    const row = page.locator(".list-item", { hasText: title });
    // ⚠️ **先等按钮变成「重新发起」** —— 取消后列表是「就地更新」的，
    // 点早了按钮还是「取消活动」⇒ 会重新弹出确认框 ⇒ 页面根本没跳。
    await expect(row.locator(".list-item__action")).toHaveText("重新发起", {
      timeout: 20_000,
    });
    await row.locator(".list-item__action").click();
    // ⚠️ **正则末尾不能带 `/`** —— URL 是 `/#/pages/create/index?from=…`
    // ⇒ 「pages/create/index/」这个子串**不会出现** ⇒ 永远等不到。
    await page.waitForURL(/pages\/create\/index[^/]/, { timeout: 30_000 });
    expect(page.url()).toContain(`from=${activityId}`);

    // ① **预填了**没变的字段
    // ⚠️ **按「卡片标题 + input 的值」断言**，别用 `getByText` ——
    // 这些是**输入框**（值在 `value` 上，文本节点里没有）。
    await expect(
      page.locator(".card", { hasText: "活动主题" }).locator("input").first(),
    ).toHaveValue(title, { timeout: 30_000 });
    await expect(
      page.locator(".card", { hasText: "集合地点" }).locator("input").first(),
    ).toHaveValue("测试地址 900 号", { timeout: 30_000 });
    await expect(
      page.locator(".card", { hasText: "集合特征" }).locator("input").first(),
    ).toHaveValue("穿黑色外套", { timeout: 30_000 });

    // ② ⚠️ **时间不预填、且必须重新选** ——
    // 原活动的开始时间**没被带过来**（页面上是发局页自己的默认日期），
    // 且**没重新选过之前不能提交**（时间强制重选）。
    // ⚠️ **按属性断言「禁用」** —— uni-app 把 `disabled` 渲染成
    // `<uni-button disabled="true">`，而 Playwright 的 `toBeDisabled()`
    // 只认原生表单元素的 `disabled` **属性** ⇒ 对 `<uni-button>` 会误报「enabled」。
    const cta = page.locator("uni-button.cta").first();
    await expect(cta).toHaveAttribute("disabled", "true");

    // ③ **手机号是空的**（读模型里没有 ⇒ 回填不了 ⇒ 团长必须重填）
    await expect(
      page
        .locator(".card", { hasText: "团长联系方式" })
        .locator("input")
        .first(),
    ).toHaveValue("", { timeout: 15_000 });

    // ④ 说清楚「提交的是**新**活动」+「要重新选时间」
    // ⚠️ **按纯文本匹配** —— Vue 模板里的 `**` 是**字面星号**（不渲染成粗体）
    await expect(page.getByText("创建一个新的活动").first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByText("请重新选择开始时间").first()).toBeVisible({
      timeout: 30_000,
    });
  });

  test("补齐手机号与时间后提交 ⇒ 生成**新活动**，**原活动仍已取消**", async ({
    page,
  }) => {
    const host = await loginAs(HOST_CODES.t3);
    const title = `e2e C13 重开 ${Date.now()}`;
    const activityId = await createHostedActivity(host.accessToken, title);

    await injectSession(page, host);
    await openHostedTab(page);

    const item = page.locator(".list-item", { hasText: title });
    await expect(item).toBeVisible({ timeout: 20_000 });
    await item.locator(".list-item__action--danger").click();
    const confirm = page.getByText("确认取消", { exact: true });
    await expect(confirm).toBeVisible({ timeout: 15_000 });
    await confirm.click();
    await expect(page.getByText("已取消").first()).toBeVisible({
      timeout: 20_000,
    });

    // ⚠️ **点那个 view，不要点里面的文字** ——
    // uni-app 把文字包在 <uni-text><span> 里，点文字会被外层盖住
    // （Playwright 报 "intercepts pointer events"）。
    const row = page.locator(".list-item", { hasText: title });
    // ⚠️ **先等按钮变成「重新发起」** —— 取消后列表是「就地更新」的，
    // 点早了按钮还是「取消活动」⇒ 会重新弹出确认框 ⇒ 页面根本没跳。
    await expect(row.locator(".list-item__action")).toHaveText("重新发起", {
      timeout: 20_000,
    });
    await row.locator(".list-item__action").click();
    // ⚠️ **正则末尾不能带 `/`** —— URL 是 `/#/pages/create/index?from=…`
    // ⇒ 「pages/create/index/」这个子串**不会出现** ⇒ 永远等不到。
    await page.waitForURL(/pages\/create\/index[^/]/, { timeout: 30_000 });

    // ⚠️ **记录提交请求体** ⇒ 断言它**不带 id**（不可能复活原活动）
    // ⚠️ **匹配器里不能用 `url.method`** —— Playwright 给的是 **URL 对象**，
    // 它**没有** `method` 属性（是 `undefined`）⇒ 那个谓词**永远不匹配**
    // ⇒ 拦截器形同虚设。方法要在 handler 里看 `route.request().method()`。
    let createBody: Record<string, unknown> | null = null;
    await page.route(
      (url) => url.pathname === "/api/v1/activities",
      async (route) => {
        if (route.request().method() === "POST") {
          createBody = route.request().postDataJSON() as Record<
            string,
            unknown
          >;
        }
        await route.continue();
      },
    );

    // ① 补齐**团长联系方式**（回填不了的那一项）
    await page
      .locator(".card", { hasText: "团长联系方式" })
      .locator("input")
      .first()
      .fill("13800138099", { timeout: 30_000 });

    // ② 选一个**将来**的日期（时间强制重选 ⇒ 用户自己选）
    // ⚠️ **必须选一个和当前值不同的** —— uni 的 picker 只在值**变了**时
    // 才派发 change ⇒ 选同一个年份不会触发 `dateTouched`。
    await pickDifferentFutureDate(page);
    await expect(page.getByText("选择日期")).toHaveCount(0, {
      timeout: 15_000,
    });

    // ③ 提交
    await page.locator("uni-button.cta").first().click();
    await page.waitForURL(/activity-detail/, { timeout: 40_000 });

    // ④ 请求体里**没有 id** ⇒ 它只能是**新建**，不可能复活原活动
    expect(createBody).not.toBeNull();
    expect(Object.keys(createBody ?? {})).not.toContain("id");
    const newId = page.url().match(/id=([0-9a-f-]+)/)?.[1];
    expect(newId, "应跳到新活动的详情页").toBeTruthy();
    expect(newId).not.toBe(activityId);

    // ⑤ **原活动仍已取消**（没有被复活）＋ ⑥ **新活动**的报名名单是空的
    // ⚠️ 两步**共用一个 context** —— 用 `finally` dispose 掉之后又拿它发请求
    // ⇒ 会报「Target page, context or browser has been closed」。
    const apiContext = await playwrightRequest.newContext();
    try {
      const res = await apiContext.get(`${API_URL}/activities/${activityId}`, {
        headers: { Authorization: `Bearer ${host.accessToken}` },
      });
      expect(res.ok()).toBeTruthy();
      const body = (await res.json()) as { status: string };
      expect(body.status).toBe("cancelled");

      // ⑥ **新活动**的报名名单是空的（不是把原活动的报名搬过来）
      const listRes = await apiContext.get(
        `${API_URL}/enrollments/activities/${newId}`,
        { headers: { Authorization: `Bearer ${host.accessToken}` } },
      );
      expect(listRes.ok()).toBeTruthy();
      const participants = (await listRes.json()) as unknown[];
      expect(participants).toHaveLength(0);
    } finally {
      await apiContext.dispose();
    }
  });
});
