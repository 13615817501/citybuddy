import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { ciLogin } from "./helpers";

/**
 * C 端发局页的端到端验证（0008c-1）。
 *
 * **验证的是「能发局」与「不编数据」**：
 *   ① 底部导航的「发起」**不再置灰**，点得进发局页；
 *   ② 发局页渲染出设计稿 C04 的那些输入位；
 *   ③ **不显示距离**（设计稿画了「距你 2.3km」，契约里没有 → 一律不显示）；
 *   ④ 提交时**不带坐标**（本期地理粒度只到行政区划）；
 *   ⑤ 发布成功 → 跳到该活动的详情页；
 *   ⑥ 报名成功后能看到**团长手机号**；取不到时**说明无法联系**、不编造；
 *   ⑦ 举报入口能提交。
 *
 * ⚠️ **为什么要 mock 掉 `POST /activities`**：
 * 真发局会**在库里造一条活动**（外加报名记录）→ 每次跑都留脏数据。
 * 这里 mock 掉提交，只验「表单 → 请求体 → 跳转」这条前端链路；
 * 后端那条真链路由 API 单测与 smoke 覆盖。
 *
 * ## CI 登录策略
 *
 * 使用 `ciLogin(page)`（见 `helpers.ts`）绕过 UI 登录，直接注入令牌。
 */

test.setTimeout(120_000);

/** 手机视口 —— 设计稿基于 390×844。 */
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

/** mock 活动详情（发布成功后跳过去的那一页）。 */
async function mockCreatedActivity(page: Page) {
  const future = new Date();
  future.setDate(future.getDate() + 7);
  await page.route(
    (url) =>
      url.pathname.startsWith("/api/v1/activities/") &&
      url.pathname !== "/api/v1/activities",
    async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: "33333333-3333-4333-8333-333333333333",
          hostId: "44444444-4444-4444-8444-444444444444",
          hostNickname: "测试团长",
          hostCreditScore: 70,
          hostRatingAverage: null,
          hostRatingCount: 0,
          isOfficial: false,
          title: "端到端发局",
          coverUrl: null,
          description: "",
          category: "sports",
          tags: [],
          city: "上海",
          district: "浦东",
          cityCode: "310000",
          districtCode: "310115",
          address: "滨江大道 100 号",
          venueNotes: null,
          equipmentNotes: null,
          meetingFeature: "穿蓝色冲锋衣，3 号场门口",
          latitude: null,
          longitude: null,
          scheduledAt: future.toISOString(),
          durationMinutes: 120,
          capacity: 4,
          enrolledCount: 0,
          feeMode: "aa",
          feeCents: null,
          status: "open",
          aiSummary: null,
          createdAt: new Date().toISOString(),
        }),
      });
    },
  );
}

test("发局页：底栏入口可用、表单渲染、提交不带坐标", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  // 记录发局请求体 —— 用来断言「不带坐标」与「带了集合特征 / 团长联系方式」
  let createBody: Record<string, unknown> | null = null;
  await page.route(
    // ⚠️ **谓词拿到的是 `URL`，没有 `method`** —— 方法要在 handler 里看
    // `route.request().method()`。
    (url) => url.pathname === "/api/v1/activities",
    async (route) => {
      if (route.request().method() !== "POST") {
        await route.fallback();
        return;
      }
      createBody = JSON.parse(route.request().postData() ?? "{}");
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          id: "33333333-3333-4333-8333-333333333333",
        }),
      });
    },
  );
  await mockCreatedActivity(page);

  await ciLogin(page);

  // ① 底栏「发起」不再是置灰态，且点得进发局页
  const createTab = page.locator(".tabbar__item", { hasText: "发起" });
  await expect(createTab).not.toHaveClass(/tabbar__item--disabled/);
  await createTab.click();
  await page.waitForURL(/\/pages\/create\/index/, { timeout: 15_000 });

  // ② 设计稿 C04 的那些输入位都在
  await expect(page.getByText("活动主题")).toBeVisible();
  await expect(page.getByText("活动分类")).toBeVisible();
  await expect(page.getByText("活动时间")).toBeVisible();
  await expect(page.getByText("集合地点")).toBeVisible();
  await expect(page.getByText("集合特征")).toBeVisible();
  await expect(page.getByText("团长联系方式")).toBeVisible();
  await expect(page.getByText("人数上限")).toBeVisible();
  await expect(page.getByText("费用模式")).toBeVisible();

  // ③ **不显示距离** —— 设计稿画了「距你 2.3km」，契约里没有
  await expect(page.getByText(/距你\s*\d/)).toHaveCount(0);
  await expect(page.getByText(/km/)).toHaveCount(0);

  // 填表
  // ⚠️ **按卡片定位，不要用 `getByPlaceholder`** ——
  // uni-app 的 H5 端把 placeholder 渲染成**输入框旁边的独立元素**，
  // 不是原生 `placeholder` 属性 → `getByPlaceholder` 找不到。
  // 按「包含那个标题的卡片」定位更稳，也更能表达意图。
  await page
    .locator(".card", { hasText: "活动主题" })
    .locator("input")
    .fill("端到端发局");
  await page
    .locator(".card", { hasText: "集合特征" })
    .locator("input")
    .fill("穿蓝色冲锋衣，3 号场门口");
  await page
    .locator(".card", { hasText: "团长联系方式" })
    .locator("input")
    .fill("13800138000");
  // ⚠️ **AA 模式下没填人均金额就不能提交**（`canSubmit` 会拦下）——
  // 设计稿 C 端发局页「费用模式」默认 AA，且「选了要收费的模式却没填金额」是前端校验的一环。
  // ⚠️ uni-app 把 class 落在 **uni-input 外层**，真正的 `<input>` 在 `.fee` 里
  // ⇒ 选 `.fee input`，别用 `input.input--fee`（那是外层 wrapper 的类）。
  await page
    .locator(".card", { hasText: "费用模式" })
    .locator(".fee input")
    .fill("35");
  // ⚠️ **活动区域必填**（0013）—— 不选区的话发布按钮是禁用的，
  // 点了等于没点。城市默认取列表第一个（上海），区要自己选。
  await page
    .locator(".card", { hasText: "集合地点" })
    .locator(".picker__field")
    .click();
  await page.waitForTimeout(600);
  await page
    .locator(".sheet__chips .cb-chip", { hasText: "黄浦" })
    .first()
    .click();
  await page.waitForTimeout(500);

  // ④ 提交 → 请求体里**没有坐标**，但有集合特征与团长联系方式
  // ⚠️ **点按钮本身，不要点里面的文字** —— 文字节点被按钮盖住，
  // Playwright 会报「intercepts pointer events」。
  await page.locator("uni-button.cta").first().click();
  await page.waitForTimeout(1500);

  expect(createBody).not.toBeNull();
  const body = createBody as unknown as Record<string, unknown>;
  expect(body.title).toBe("端到端发局");
  expect(body.meetingFeature).toBe("穿蓝色冲锋衣，3 号场门口");
  expect(body.hostContactPhone).toBe("13800138000");
  // ⚠️ 区域**必填** ⇒ 请求体里必须有它（0013）
  expect(body.district).toBe("黄浦");
  // ⚠️ AA 模式下填了「35」→ 请求体里是分（3500）
  expect(body.feeCents).toBe(3500);
  // ⚠️ **坐标不传** —— 本期地理粒度只到行政区划
  expect(body.latitude).toBeUndefined();
  expect(body.longitude).toBeUndefined();
  // ⚠️ **空值不能进请求体**（`undefined` 会被 `uni.request` 序列化成字符串）
  expect(JSON.stringify(body)).not.toContain("undefined");

  // ⑤ 发布成功 → 跳到详情页
  await page.waitForURL(/\/pages\/activity-detail\/index/, { timeout: 15_000 });

  expect(errors).toEqual([]);
});

/**
 * 0013：**活动区域必填** —— 没选区就不能发布。
 *
 * ⚠️ 发布按钮此时是**禁用**的（`canSubmit` 为 false）⇒ 用户点不动，
 * 所以断言的是「按钮禁用 + 状态是未完成 + **请求根本没发出去**」，
 * 而不是「点了之后报什么错」。
 */
test("未选活动区域不能发布（区域必填）", async ({ page }) => {
  let createBody: Record<string, unknown> | null = null;
  await page.route(
    (url) => url.pathname === "/api/v1/activities",
    async (route) => {
      if (route.request().method() !== "POST") {
        await route.fallback();
        return;
      }
      createBody = JSON.parse(route.request().postData() ?? "{}");
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ id: "33333333-3333-4333-8333-333333333333" }),
      });
    },
  );
  await ciLogin(page);
  await page.goto("/#/pages/create/index");
  await page.waitForTimeout(1200);

  // 其它必填项都填好，**只留区域没选**
  await page
    .locator(".card", { hasText: "活动主题" })
    .locator("input")
    .fill("端到端发局");
  await page
    .locator(".card", { hasText: "费用模式" })
    .locator(".fee input")
    .fill("35");
  await page
    .locator(".card", { hasText: "团长联系方式" })
    .locator("input")
    .fill("13800138000");
  await page.waitForTimeout(400);

  // 按钮禁用 + 状态未完成
  await expect(page.locator(".submitbar__value-text")).toHaveText("未完成");
  expect(
    await page
      .locator("uni-button.cta")
      .first()
      .evaluate((el) => el.hasAttribute("disabled")),
  ).toBe(true);

  // 打开区域选择器又没选 ⇒ **就地说明缺哪一项**
  await page
    .locator(".card", { hasText: "集合地点" })
    .locator(".picker__field")
    .click();
  await page.waitForTimeout(500);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  await expect(
    page.locator(".card", { hasText: "集合地点" }).locator(".field-error"),
  ).toContainText("活动区域");

  // **请求根本没发出去**
  expect(createBody).toBeNull();
});

/**
 * 0013：**团长联系方式必填** —— 没填手机号就不能发布。
 */
test("未填团长联系方式不能发布（联系方式必填）", async ({ page }) => {
  let createBody: Record<string, unknown> | null = null;
  await page.route(
    (url) => url.pathname === "/api/v1/activities",
    async (route) => {
      if (route.request().method() !== "POST") {
        await route.fallback();
        return;
      }
      createBody = JSON.parse(route.request().postData() ?? "{}");
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ id: "33333333-3333-4333-8333-333333333333" }),
      });
    },
  );
  await ciLogin(page);
  await page.goto("/#/pages/create/index");
  await page.waitForTimeout(1200);

  await page
    .locator(".card", { hasText: "活动主题" })
    .locator("input")
    .fill("端到端发局");
  await page
    .locator(".card", { hasText: "费用模式" })
    .locator(".fee input")
    .fill("35");
  // 选一个区域（浦东），**只留手机号没填**
  await page
    .locator(".card", { hasText: "集合地点" })
    .locator(".picker__field")
    .click();
  await page.waitForTimeout(600);
  await page
    .locator(".sheet__chips .cb-chip", { hasText: "黄浦" })
    .first()
    .click();
  await page.waitForTimeout(500);
  await page.waitForTimeout(400);

  await expect(page.locator(".submitbar__value-text")).toHaveText("未完成");
  expect(
    await page
      .locator("uni-button.cta")
      .first()
      .evaluate((el) => el.hasAttribute("disabled")),
  ).toBe(true);

  // 失焦 ⇒ 红字说明「为必填项」
  const phone = page
    .locator(".card", { hasText: "团长联系方式" })
    .locator("input");
  await phone.click();
  await phone.fill("138");
  await phone.blur();
  await page.waitForTimeout(400);
  await expect(
    page.locator(".card", { hasText: "团长联系方式" }).locator(".field-error"),
  ).toContainText("手机号");

  expect(createBody).toBeNull();
});

test("底栏「我的」不再置灰，点击跳个人中心（个人中心归 0008c-2）", async ({
  page,
}) => {
  await ciLogin(page);

  // ⚠️ `ciLogin` 停在**广场页**，底栏在广场页上 ——
  // 原来这个用例名叫「发局页：底部导航的「我的」仍置灰」，
  // 但**发局页根本没有底栏**（它是被压栈的子页面）→ 名字是错的。
  const profileTab = page.locator(".tabbar__item", { hasText: "我的" });
  await expect(profileTab).not.toHaveClass(/tabbar__item--disabled/);
  await profileTab.click();
  await page.waitForURL(/\/pages\/profile\/index/, { timeout: 15_000 });
  await expect(page.getByText("个人中心")).toBeVisible();
});

/** 报名成功后要看到的那一页所需的 mock（详情 + 报名 + 紧急联系人）。 */
async function mockEnrollmentFlow(
  page: Page,
  options: { hostPhone: string | null },
) {
  const future = new Date();
  future.setDate(future.getDate() + 7);
  await page.route(
    (url) =>
      url.pathname.startsWith("/api/v1/activities/") &&
      url.pathname !== "/api/v1/activities",
    async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: "11111111-1111-4111-8111-111111111111",
          hostId: "22222222-2222-4222-8222-222222222222",
          hostNickname: "测试团长",
          hostCreditScore: 96,
          hostRatingAverage: 4.9,
          hostRatingCount: 12,
          isOfficial: false,
          title: "周六滨江羽毛球新手局",
          coverUrl: null,
          description: "",
          category: "sports",
          tags: ["羽毛球"],
          city: "上海",
          district: "浦东",
          cityCode: "310000",
          districtCode: "310115",
          address: "滨江大道 100 号",
          venueNotes: null,
          equipmentNotes: null,
          meetingFeature: "穿蓝色冲锋衣，3 号场门口等",
          latitude: null,
          longitude: null,
          scheduledAt: future.toISOString(),
          durationMinutes: 120,
          capacity: 8,
          enrolledCount: 3,
          feeMode: "aa",
          feeCents: null,
          status: "open",
          aiSummary: null,
          createdAt: new Date().toISOString(),
        }),
      });
    },
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/v1/enrollments/activities/"),
    async (route) => {
      if (route.request().method() !== "POST") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify([]),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: "33333333-3333-4333-8333-333333333333",
          activityId: "11111111-1111-4111-8111-111111111111",
          userId: "44444444-4444-4444-8444-444444444444",
          userNickname: "我",
          status: "pending",
          emergencyContactName: "张阿姨",
          emergencyContactPhone: "******",
          agreementAcceptedAt: new Date().toISOString(),
          createdAt: new Date().toISOString(),
        }),
      });
    },
  );
  await page.route(
    (url) => url.pathname === "/api/v1/emergency-contacts/me",
    async (route) => {
      await route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({
          error: { code: "EMERGENCY_CONTACT_NOT_FOUND", message: "没填过" },
        }),
      });
    },
  );
  // 团长联系方式：**只有已报名者能取到**（这里 mock 报名成功后的状态）
  await page.route(
    (url) => url.pathname.endsWith("/host-contact"),
    async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ phone: options.hostPhone }),
      });
    },
  );
}

test("报名成功 → 看到团长手机号；取不到时说明无法联系、不编造", async ({
  page,
}) => {
  await ciLogin(page);
  await mockEnrollmentFlow(page, { hostPhone: "13800138000" });

  await page.goto(
    "/#/pages/activity-detail/index?id=11111111-1111-4111-8111-111111111111",
  );
  await page.waitForTimeout(2000);

  await page.locator("uni-input input").first().fill("张阿姨");
  await page.locator("uni-input input").nth(1).fill("13800138000");
  await page.locator(".agreement").click();
  await page.locator(".actionbar__cta").click();
  await page.waitForTimeout(2000);

  await expect(page.getByText("预约席位锁定成功")).toBeVisible();
  // 团长填了手机号 → **展示那个手机号**
  await expect(page.getByText("13800138000").first()).toBeVisible();
  // ⚠️ **不出现微信号 / 二维码**（PRD §6 的硬约束）
  await expect(page.getByText(/微信号|二维码/).first()).toHaveCount(0);
});

test("团长没填联系方式 → 说明无法联系，不编造一个号码", async ({ page }) => {
  await ciLogin(page);
  await mockEnrollmentFlow(page, { hostPhone: null });

  await page.goto(
    "/#/pages/activity-detail/index?id=11111111-1111-4111-8111-111111111111",
  );
  await page.waitForTimeout(2000);

  await page.locator("uni-input input").first().fill("张阿姨");
  await page.locator("uni-input input").nth(1).fill("13800138000");
  await page.locator(".agreement").click();
  await page.locator(".actionbar__cta").click();
  await page.waitForTimeout(2000);

  await expect(
    page.getByText(/当前无法通过平台联系团长/).first(),
  ).toBeVisible();
  // ⚠️ **不编造号码**
  await expect(page.locator(".contact__phone")).toHaveCount(0);
  // ⚠️ **0013 历史兼容回归**：写侧收紧后，读侧仍要能正常渲染
  // 「没有联系方式」的历史活动 —— 页面**不能**冒出 undefined/null 字样。
  const bodyText = await page.locator("body").innerText();
  expect(bodyText).not.toContain("undefined");
  expect(bodyText).not.toContain("null");
});

test("举报团长：原因必填，提交后给出受理回执", async ({ page }) => {
  await ciLogin(page);
  await mockEnrollmentFlow(page, { hostPhone: "13800138000" });

  let reportBody: Record<string, unknown> | null = null;
  await page.route(
    (url) => url.pathname === "/api/v1/reports",
    async (route) => {
      if (route.request().method() !== "POST") {
        await route.fallback();
        return;
      }
      reportBody = JSON.parse(route.request().postData() ?? "{}");
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ id: "55555555-5555-4555-8555-555555555555" }),
      });
    },
  );

  await page.goto(
    "/#/pages/activity-detail/index?id=11111111-1111-4111-8111-111111111111",
  );
  await page.waitForTimeout(2000);

  await page.locator("uni-input input").first().fill("张阿姨");
  await page.locator("uni-input input").nth(1).fill("13800138000");
  await page.locator(".agreement").click();
  await page.locator(".actionbar__cta").click();
  await page.waitForTimeout(2000);

  /**
   * ⚠️ **先关掉「报名成功」弹层**（2026-12-21 的修复：团长联系方式与举报入口
   * 从「报名成功弹层」移到了**活动详情页主体** —— 报名关系是持久的，
   * 弹层一关联系方式就没了，那是个 bug）。
   * 真实用户路径也是「报名成功 → 完成并返回活动 → 在详情页举报」。
   */
  await page.locator(".modal__done").click();
  await expect(page.locator(".modal")).toHaveCount(0);

  // 举报入口在**看到手机号之后**才出现（没有联系方式就没什么可举报的）
  await expect(page.getByText("遇到骚扰？举报团长")).toBeVisible();

  // 原因为空 → 拦住（不发请求）
  await page.locator(".report__submit").click();
  await page.waitForTimeout(500);
  expect(reportBody).toBeNull();

  // 填了原因 → 提交，**举报对象是团长这个用户**（不是活动）
  // ⚠️ `uni-textarea` 是**外层包装**，真正的 `<textarea>` 在它里面
  await page
    .locator(".report__input textarea")
    .fill("团长用这个号码反复骚扰我");
  await page.locator(".report__submit").click();
  await page.waitForTimeout(1000);

  expect(reportBody).not.toBeNull();
  const body = reportBody as unknown as Record<string, unknown>;
  expect(body.targetType).toBe("user");
  expect(body.targetId).toBe("22222222-2222-4222-8222-222222222222");
  expect(body.reason).toBe("团长用这个号码反复骚扰我");
  await expect(page.getByText(/举报已提交/).first()).toBeVisible();
});
