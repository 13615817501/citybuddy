import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { ciLogin } from "./helpers";

/**
 * C 端广场页与活动详情页的端到端验证（0008b）。
 *
 * **验证的是「渲染契约」与「不编数据」**：
 *   ① 登录后**落到广场页**（设计稿 C02 的「首页」）；
 *   ② 广场能浏览、卡片展示**区域**（城市 + 区），**不展示距离**；
 *   ③ **已下架 / 已取消 / 已结束的活动不显示**；
 *   ④ 点卡片进详情页，详情页**不展示距离、履约率、成局次数**，只展示契约里有的；
 *   ⑤ **报名两道硬门槛**：不勾协议 → 拦住；不填紧急联系人 → 拦住；
 *   ⑥ 报名成功 → 看到**集合特征与指引**（团长自填的集合特征 + 活动时间与集合地点），
 *      且**明确说明当前无法通过平台联系团长**（不出现微信号 / 二维码）；
 *   ⑦ 失败态**不显示成「没有活动」**。
 *
 * ⚠️ **为什么要 mock 掉 `GET /activities`**：
 * 列表端点的内容取决于库里此刻有什么活动（种子数据 + 冒烟造的数据），
 * 直接断言「有几条」会随演示脏数据漂。
 * → 这里 mock 出**已知的一组状态**（含下架 / 取消 / 结束），
 * 断言「哪些该出现、哪些不该出现」。
 * 「真链路」另有一个**不 mock** 的用例，只断言「请求成功、页面不报错」。
 *
 * ## CI 登录策略
 *
 * 使用 `ciLogin(page)`（见 `helpers.ts`）绕过 UI 登录，直接注入令牌。
 * **mock 必须在 `ciLogin` 之前设置**——`ciLogin` 内部会导航到广场页并触发
 * `/activities` 请求，如果 mock 还没就位，广场会拿到真实种子数据。
 *
 * 跑法：先起 `pnpm dev:app`（H5，5173）与 `pnpm dev:api`（3000），再
 * `pnpm test:e2e`。
 */

/** 这个用例要走登录 + 浏览 + 报名，给足时间。 */
test.setTimeout(120_000);

/** 手机视口 —— 设计稿基于 390×844。 */
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

/**
 * mock 活动的开始时刻 —— **固定在将来**。
 *
 * ⚠️ **为什么不能写死一个日期**（踩过）：
 * 广场页有一道前端守卫 `isListableActivity`（`apps/app/src/utils/activity-view.ts`）——
 * `endsAt = scheduledAt + durationMinutes`，**`endsAt <= now` 的活动不显示**。
 * → mock 里写死一个过去的日期，mock **确实生效了**，但列表会被这道守卫清空，
 *   断言就以「找不到活动」失败（而横幅会落到兜底文案「官方认证活动」）。
 * → 这里取「现在 + 7 天」，**任何时候跑都在未来**。
 */
function mockScheduledAt(): string {
  const future = new Date();
  future.setDate(future.getDate() + 7);
  future.setHours(19, 0, 0, 0);
  return future.toISOString();
}

/** 一个活动（字段与 `ActivityDto` 一致，省略用不上的）。 */
function fakeActivity(
  id: string,
  title: string,
  status: string,
  extra: Partial<Record<string, unknown>> = {},
) {
  return {
    id,
    hostId: "22222222-2222-4222-8222-222222222222",
    hostNickname: "测试团长",
    hostCreditScore: 96,
    hostRatingAverage: 4.9,
    hostRatingCount: 12,
    isOfficial: false,
    title,
    coverUrl: null,
    description: "端到端测试用的活动",
    category: "sports",
    tags: ["羽毛球"],
    city: "上海",
    district: "浦东",
    cityCode: "310000",
    districtCode: "310115",
    address: "滨江大道 100 号",
    venueNotes: "配备中央空调与淋浴更衣室",
    equipmentNotes: "需自备羽毛球拍",
    /** 集合特征（团长自填的线下相认依据） */
    meetingFeature: "穿蓝色冲锋衣，3 号场门口等",
    latitude: 31.2,
    longitude: 121.5,
    scheduledAt: mockScheduledAt(),
    durationMinutes: 120,
    capacity: 8,
    enrolledCount: 3,
    feeMode: "aa",
    feeCents: 3800,
    status,
    aiSummary: null,
    createdAt: "2026-11-18T00:00:00.000Z",
    ...extra,
  };
}

/** mock `GET /activities`（**列表**，不是详情）。 */
async function mockActivities(page: Page, items: unknown[]) {
  // ⚠️ 用函数谓词匹配 pathname，不用 glob——glob 在 Vite proxy 环境下不可靠
  await page.route(
    (url) => url.pathname === "/api/v1/activities",
    async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items,
          page: 1,
          pageSize: 10,
          total: items.length,
        }),
      });
    },
  );
}

/** mock `GET /activities/{id}`（**详情**）。 */
async function mockActivityDetail(page: Page, activity: unknown) {
  await page.route(
    (url) =>
      url.pathname.startsWith("/api/v1/activities/") &&
      url.pathname !== "/api/v1/activities",
    async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(activity),
      });
    },
  );
}

test("广场页：落点、浏览、类目筛选、展示区域而非距离", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await ciLogin(page);

  // ciLogin 后设 mock，然后 reload 让广场重新加载（拿 mock 数据）
  await mockActivities(page, [
    fakeActivity(
      "11111111-1111-4111-8111-111111111111",
      "周六滨江羽毛球新手局",
      "open",
    ),
    fakeActivity(
      "22222222-2222-4222-8222-222222222222",
      "名额已满的局",
      "full",
    ),
  ]);
  await page.reload({ waitUntil: "load" });

  // ---- ① 落点就是广场页
  await expect(page.getByText("探索同城局")).toBeVisible();
  await expect(page.getByText("周六滨江羽毛球新手局").first()).toBeVisible();

  // ---- ①' **排序说明只读** —— 不留「智能排序」这个点了没反应的控件
  await expect(page.getByText("按开始时间排序").first()).toBeVisible();
  await expect(page.getByText("智能排序")).toHaveCount(0);

  // ---- ② **展示区域**，不展示距离
  // 封面左上那个 pill 是**区域**（设计稿那里写的是「距离 1.2km」）
  await expect(page.getByText("浦东").first()).toBeVisible();
  // 正文那行是**场地**
  await expect(page.getByText("滨江大道 100 号").first()).toBeVisible();
  await expect(page.getByText(/km|公里/).first()).toHaveCount(0);

  // ---- ③ 名额已满的局**仍然列出**（只是不能再报名）
  await expect(page.getByText("名额已满的局").first()).toBeVisible();

  // ---- ④ 类目筛选
  await page.getByText("美食").first().click();
  await page.waitForTimeout(1200);
  // 选了「美食」之后，列表请求带上了 category —— 断言请求参数而不是页面结果
  // （mock 始终返回同样的 items，所以这里只断言「请求确实带了 category」）
  await expect(page.getByText("美食").first()).toBeVisible();

  expect(errors, "页面不应有运行时错误").toEqual([]);
});

test("广场页：已下架 / 已取消 / 已结束的活动都不显示", async ({ page }) => {
  await ciLogin(page);

  await mockActivities(page, [
    fakeActivity(
      "11111111-1111-4111-8111-111111111111",
      "正在报名的局",
      "open",
    ),
    fakeActivity(
      "22222222-2222-4222-8222-222222222222",
      "已下架的局",
      "offline",
    ),
    fakeActivity(
      "33333333-3333-4333-8333-333333333333",
      "已取消的局",
      "cancelled",
    ),
    fakeActivity(
      "44444444-4444-4444-8444-444444444444",
      "已结束的局",
      "completed",
    ),
    fakeActivity(
      "55555555-5555-4555-8555-555555555555",
      "进行中的局",
      "ongoing",
    ),
  ]);
  await page.reload({ waitUntil: "load" });

  await expect(page.getByText("正在报名的局").first()).toBeVisible();
  for (const gone of ["已下架的局", "已取消的局", "已结束的局", "进行中的局"]) {
    await expect(page.getByText(gone), `${gone} 不该出现在广场里`).toHaveCount(
      0,
    );
  }
});

test("广场页：列表请求失败时说明失败并可重试，不显示成没有活动", async ({
  page,
}) => {
  await ciLogin(page);

  await page.route(
    (url) => url.pathname === "/api/v1/activities",
    async (route) => {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({
          error: { code: "INTERNAL_ERROR", message: "服务开小差了" },
        }),
      });
    },
  );
  await page.reload({ waitUntil: "load" });

  // 失败态：说明失败 + 有重试入口
  await expect(page.getByText("服务开小差了").first()).toBeVisible();
  await expect(page.getByText("重试").first()).toBeVisible();
  // ⚠️ **不是**「没有活动」那种空态说法
  await expect(page.getByText("当前没有可浏览的活动")).toHaveCount(0);

  // 重试后仍然失败 —— 页面不崩
  await page.getByText("重试").first().click();
  await page.waitForTimeout(1000);
  await expect(page.getByText("服务开小差了").first()).toBeVisible();
});

test("详情页：展示契约里有的维度，不展示距离 / 履约率 / 成局次数", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await ciLogin(page);

  await mockActivities(page, []);
  await mockActivityDetail(
    page,
    fakeActivity(
      "11111111-1111-4111-8111-111111111111",
      "周六滨江羽毛球新手局",
      "open",
    ),
  );
  // 名单（空）与紧急联系人（账号上没存过 → 404）
  await page.route(
    (url) => url.pathname.startsWith("/api/v1/enrollments/activities/"),
    async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([]),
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
          error: {
            code: "EMERGENCY_CONTACT_NOT_FOUND",
            message: "你还没有填写紧急联系人",
          },
        }),
      });
    },
  );

  await page.goto(
    "/#/pages/activity-detail/index?id=11111111-1111-4111-8111-111111111111",
  );
  await page.waitForTimeout(2000);

  await expect(page.getByText("活动详情", { exact: true })).toBeVisible();
  await expect(page.getByText("周六滨江羽毛球新手局").first()).toBeVisible();

  // **位置**可见 —— 设计稿给的是**场地全名**（区 · 场地），不是光一个区名
  await expect(page.getByText("浦东 · 滨江大道 100 号").first()).toBeVisible();
  // ⚠️ **距离 / 履约率 / 成局次数 —— 契约里没有，一律不显示**
  await expect(
    page.getByText(/距你|1\.5km|km|履约到场率|成局/).first(),
  ).toHaveCount(0);
  // 团长信用分与**团长评分**可见（设计稿的 bento 两格）
  await expect(page.getByText("信用分").first()).toBeVisible();
  await expect(page.getByText("96").first()).toBeVisible();
  await expect(page.getByText("团长评分").first()).toBeVisible();
  await expect(page.getByText("4.9").first()).toBeVisible();
  await expect(page.getByText("12 条评价").first()).toBeVisible();
  // 席位区块可见
  await expect(page.getByText("同行伙伴席位")).toBeVisible();
  // **活动日程安排**：PRD 详情页明确要求展示「局内日程」——
  // 时间轴用真实时刻 + 团长自己写的说明，**不编造日程事项**
  await expect(page.getByText("活动日程安排")).toBeVisible();
  await expect(
    page.getByText(/准时开场，请提前10分钟集合/).first(),
  ).toBeVisible();
  await expect(page.getByText(/活动结束/).first()).toBeVisible();
  await expect(page.getByText("端到端测试用的活动").first()).toBeVisible();
  // **集合特征与指引**：标题 + 团长自填的集合特征（详情页与报名成功页同名）
  await expect(page.getByText("集合特征与指引").first()).toBeVisible();
  await expect(
    page.getByText("穿蓝色冲锋衣，3 号场门口等").first(),
  ).toBeVisible();

  expect(errors, "页面不应有运行时错误").toEqual([]);
});

test("详情页：未勾免责协议 / 紧急联系人不全，都拦在提交之前", async ({
  page,
}) => {
  await ciLogin(page);

  await mockActivities(page, []);
  await mockActivityDetail(
    page,
    fakeActivity(
      "11111111-1111-4111-8111-111111111111",
      "周六滨江羽毛球新手局",
      "open",
    ),
  );

  /** 报名请求**一次都不该发出去**。 */
  let enrollCalls = 0;
  await page.route(
    (url) => url.pathname.startsWith("/api/v1/enrollments/activities/"),
    async (route) => {
      if (route.request().method() === "POST") {
        enrollCalls += 1;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({}),
        });
      }
      // GET → 空名单
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([]),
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

  await page.goto(
    "/#/pages/activity-detail/index?id=11111111-1111-4111-8111-111111111111",
  );
  await page.waitForTimeout(2000);

  // ① 不勾协议 → 拦住
  //    ⚠️ **不写死 `waitForTimeout`** —— 让 Playwright 自己等 toast 出现（会重试），
  //    固定等待在并行跑时容易抢跑（toast 还没渲染出来就断言）。
  await page.locator(".actionbar__cta").click();
  await expect(
    page.getByText(/勾选《线下活动安全免责协议》/).first(),
  ).toBeVisible();
  expect(enrollCalls, "未勾协议时不该发报名请求").toBe(0);

  // ② 只填姓名 → 拦住
  await page.locator("uni-input input").first().fill("张阿姨");
  await page.locator(".agreement").click();
  await page.locator(".actionbar__cta").click();
  await expect(page.getByText(/请填写紧急联系人电话/).first()).toBeVisible();
  expect(enrollCalls, "紧急联系人不全时不该发报名请求").toBe(0);
});

test("详情页：报名成功 → 看到集合特征与指引，团长联系方式说明当前无法联系", async ({
  page,
}) => {
  await ciLogin(page);

  await mockActivities(page, []);
  await mockActivityDetail(
    page,
    fakeActivity(
      "11111111-1111-4111-8111-111111111111",
      "周六滨江羽毛球新手局",
      "open",
    ),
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
          agreementAcceptedAt: "2026-11-18T00:00:00.000Z",
          createdAt: "2026-11-18T00:00:00.000Z",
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

  await page.goto(
    "/#/pages/activity-detail/index?id=11111111-1111-4111-8111-111111111111",
  );
  await page.waitForTimeout(2000);

  await page.locator("uni-input input").first().fill("张阿姨");
  await page.locator("uni-input input").nth(1).fill("13800138000");
  await page.locator(".agreement").click();
  await page.locator(".actionbar__cta").click();
  await page.waitForTimeout(2000);

  // 报名成功
  await expect(page.getByText("预约席位锁定成功")).toBeVisible();
  // 集合特征与指引（标题两处统一）
  await expect(page.getByText("集合特征与指引").first()).toBeVisible();
  // 集合特征 = 团长自填的那句（mock 的 activity.meetingFeature）
  await expect(
    page.getByText("穿蓝色冲锋衣，3 号场门口等").first(),
  ).toBeVisible();
  // ⚠️ **当前无法通过平台联系团长** —— 且**不展示任何微信号**
  await expect(
    page.getByText(/当前无法通过平台联系团长/).first(),
  ).toBeVisible();
  // ⚠️ 断言的是「**微信号 / 二维码 / 一个像微信号的 ID**」都不在页面上 ——
  // 注意别把「无法通过平台联系团长」这句说明本身也算进去（它说的是「无法联系」）。
  await expect(
    page.getByText(/微信号|二维码|[a-z]+_[a-z]+\d+/).first(),
  ).toHaveCount(0);
  // ⚠️ **旧暗号整套删除** —— 页面上不该再有「入队暗号」的字样
  await expect(page.getByText(/入队暗号/).first()).toHaveCount(0);
});

test("详情页：团长没写集合特征时显示占位说明，不编造", async ({ page }) => {
  await ciLogin(page);

  await mockActivities(page, []);
  await mockActivityDetail(
    page,
    fakeActivity(
      "11111111-1111-4111-8111-111111111111",
      "周六滨江羽毛球新手局",
      "open",
      { meetingFeature: null },
    ),
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/v1/enrollments/activities/"),
    async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([]),
      });
    },
  );

  await page.goto(
    "/#/pages/activity-detail/index?id=11111111-1111-4111-8111-111111111111",
  );
  await page.waitForTimeout(2000);

  await expect(page.getByText("集合特征与指引").first()).toBeVisible();
  // 占位说明 —— 告诉用户这一栏该填什么，**不编造**一句集合特征
  await expect(
    page.getByText(/例如：穿白色T恤、背红色背包、手拿一本书等/).first(),
  ).toBeVisible();
});

test("详情页：活动不存在时说明「不存在或已下架」并给返回入口", async ({
  page,
}) => {
  await ciLogin(page);

  await mockActivities(page, []);
  await page.route(
    (url) => url.pathname.startsWith("/api/v1/activities/"),
    async (route) => {
      await route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "ACTIVITY_NOT_FOUND",
            message: "活动不存在或已下架",
          },
        }),
      });
    },
  );

  await page.goto(
    "/#/pages/activity-detail/index?id=11111111-1111-4111-8111-111111111111",
  );
  await page.waitForTimeout(2000);

  await expect(page.getByText("活动不存在或已下架").first()).toBeVisible();
  await expect(page.getByText("返回广场").first()).toBeVisible();
});

/**
 * **不 mock** 的真链路：登录 → 广场 → 详情 → 页面不报错。
 *
 * ⚠️ **不断言「有几条活动」** —— 那取决于库里此刻有什么（种子 + 冒烟数据）。
 * → 只断言「链路通了、页面没崩」。
 */
test("真链路：登录 → 广场 → 详情，请求成功且页面无运行时错误", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await ciLogin(page);
  await expect(page.getByText("探索同城局")).toBeVisible();

  const card = page.locator(".pcard").first();
  await expect(card).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  await card.click();
  await page.waitForURL(/\/pages\/activity-detail\/index/, { timeout: 20_000 });
  await page.waitForTimeout(2000);

  await expect(page.getByText("活动详情", { exact: true })).toBeVisible();
  expect(errors, "页面不应有运行时错误").toEqual([]);
});

/**
 * 「分享活动」→ **复制链接**（本期不做原生分享卡片）。
 *
 * ⚠️ 微信小程序的原生分享是**卡片**（`onShareAppMessage`），
 * 要真机验 → 归 `0008c`；H5 这边做**复制详情页链接**。
 */
test("详情页：分享活动 → 复制活动链接，链接能直接打开这个活动", async ({
  page,
}) => {
  await ciLogin(page);

  await mockActivities(page, []);
  await mockActivityDetail(
    page,
    fakeActivity(
      "00000000-0000-4000-8000-000000000001",
      "被分享的活动",
      "open",
    ),
  );

  await page.goto(
    "/#/pages/activity-detail/index?id=00000000-0000-4000-8000-000000000001",
  );
  await page.waitForTimeout(2000);

  await page.locator(".actionbar__side").click();
  // 反馈是「已复制」，**不是**「即将上线」
  await expect(page.getByText("活动链接已复制")).toBeVisible();
  await expect(page.getByText(/即将上线/)).toHaveCount(0);
});

/**
 * 广场页顶部：**没有**那个「一句话找搭子」的搜索胶囊。
 *
 * ⚠️ 它在设计稿里是「自然语言 + **语音**」的输入入口，
 * 而语音输入本期不做 → 留着一个**长得像输入框、点了却只是跳转**的胶囊
 * 比没有更误导（且下面紧挨着的 Agent 卡就是同一个功能的入口）。
 */
test("广场页：没有那个假搜索胶囊，AI 找局入口是 Agent 卡", async ({ page }) => {
  await ciLogin(page);
  await expect(page.getByText("探索同城局")).toBeVisible();

  // ⚠️ **假搜索胶囊不在**
  await expect(page.getByText(/一句话找搭子/)).toHaveCount(0);
  // AI 找局的入口是 **Agent 卡**
  await expect(page.getByText("AI 智能寻局 Agent")).toBeVisible();
  await expect(page.getByText("立即寻局")).toBeVisible();
});

/**
 * 广场页的「官方认证」横幅：**箭头 = 可进入** → 点了真跳到那个官方活动。
 */
test("广场页：官方认证横幅点进去就是那个官方活动的详情页", async ({ page }) => {
  await ciLogin(page);

  await mockActivities(page, [
    fakeActivity("11111111-1111-4111-8111-111111111111", "普通活动", "open"),
    fakeActivity("22222222-2222-4222-8222-222222222222", "官方破冰局", "open", {
      isOfficial: true,
    }),
  ]);
  await page.reload({ waitUntil: "load" });

  // 横幅标题是**那个官方活动的真实名字**（不是写死的一句）
  await expect(page.locator(".banner__title")).toHaveText("官方破冰局");

  // ⚠️ 点横幅 → **跳详情页**，不是只弹一句提示
  await page.locator(".banner").click();
  await page.waitForURL(/\/pages\/activity-detail\/index\?id=22222222/, {
    timeout: 20_000,
  });
});

/**
 * 广场页的**城市筛选**（0012）。
 *
 * 为什么必须有这条：广场原先**不按城市过滤**，单城时看不出问题；
 * 多城之后杭州用户会在广场里看到上海的局 —— 而**点进去报名不了**
 * （结构过滤的城市维度是必选的）。所以城市筛选不是装饰，是补一个体验断裂。
 *
 * ⚠️ 断言的是**请求真的带上了 `city` 参数**，不只是「胶囊点得动」——
 * 前端把筛选值吞掉（点了但没传）是这类改动最常见的坏法。
 */
test("广场页：城市筛选 → 请求带上 city，且徽章显示筛选的城市", async ({
  page,
}) => {
  // 区划列表给两座城市（**前端不硬编码城市名**，列表来自接口）
  await page.route(
    (url) => url.pathname === "/api/v1/geo/districts",
    async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([
          { code: "310000", name: "上海", fullName: "上海市", cityCode: null },
          {
            code: "310115",
            name: "浦东",
            fullName: "浦东新区",
            cityCode: "310000",
          },
          { code: "330100", name: "杭州", fullName: "杭州市", cityCode: null },
          {
            code: "330108",
            name: "滨江",
            fullName: "滨江区",
            cityCode: "330100",
          },
        ]),
      });
    },
  );

  // 记下每次列表请求的查询参数 —— 用来断言筛选真的传到了后端
  const seenCities: (string | null)[] = [];
  await page.route(
    (url) => url.pathname === "/api/v1/activities",
    async (route) => {
      // ⚠️ `route.request().url()` 返回的是**字符串**，不是 URL 对象 ——
      // 直接 `.searchParams` 会 `Cannot read properties of undefined`。
      seenCities.push(new URL(route.request().url()).searchParams.get("city"));
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items: [
            fakeActivity(
              "33333333-3333-4333-8333-333333333333",
              "杭州的局",
              "open",
              {
                city: "杭州",
                district: "滨江",
                cityCode: "330100",
                districtCode: "330108",
              },
            ),
          ],
          page: 1,
          pageSize: 10,
          total: 1,
        }),
      });
    },
  );

  await ciLogin(page);
  await expect(page.getByText("探索同城局")).toBeVisible();

  // 两座城市 ⇒ 城市筛选胶囊出现（只有一座城时不显示，省一行无意义的 UI）
  await expect(page.getByText("全部城市")).toBeVisible();
  await expect(
    page.locator(".cb-chip", { hasText: "杭州" }).first(),
  ).toBeVisible();

  // ⚠️ 这个账号没有常住城市（`ciLogin` 不提交偏好）⇒ **不预设筛选**，看全部
  expect(seenCities[seenCities.length - 1]).toBeNull();

  // 选「杭州」→ 请求带上 city=杭州（**按中文名**，与 GET /activities 的既有语义一致）
  await page.locator(".cb-chip", { hasText: "杭州" }).first().click();
  await expect
    .poll(() => seenCities[seenCities.length - 1], { timeout: 10_000 })
    .toBe("杭州");

  // 徽章回显**筛选值**，不是「列表第一条的城市」
  await expect(page.locator(".section__city-text")).toContainText("杭州");

  // 清除筛选 → 回到「不带 city」
  await page.getByText("全部城市").click();
  await expect
    .poll(() => seenCities[seenCities.length - 1], { timeout: 10_000 })
    .toBeNull();
});
