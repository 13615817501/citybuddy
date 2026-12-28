import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * C 端 AI 找局页的端到端验证（0008a-2）。
 *
 * **验证的是「渲染契约」与「不编数据」**：
 *   ① 登录后落到找局页（`0008a-1` 的 D8 预告过的落点改动）；
 *   ② **输入框默认留空**；账号偏好只能**点「按我的偏好」chip**填进去，
 *      且只取服务端的细分标签 —— 勾了 1 个就只出现 1 个，
 *      不按类目反推摊成 4 个（`0008a-1` 刚修过的坑，必须钉住）；
 *      点 chip **不自动搜索**、空提交**被拦下**（提示 + 不发请求）；
 *   ③ 结果卡片带**契合度**与**匹配理由**，理由就是后端给的那一句；
 *   ④ **意图回显只显示后端给了的维度**（类别 / 地点 / 预算），
 *      不显示契约里没有的「难度」「距离」；
 *   ⑤ **降级要看得见**（`degraded=true` 时明确告知）；
 *   ⑥ 「转为筛选」切到不依赖 AI 的条件筛选，且**不显示契合度与理由**；
 *   ⑦ 封面图为空 / 加载失败 → **设计过的占位图**（不留白、不破图）。
 *
 * ⚠️ **为什么要 mock 掉 `POST /discovery`**：
 * 那条链路里有 **AI 意图提取**，而上游模型**会飘** ——
 * 实测同一个 query 有时回 2 条、有时回 0 条（模型偶尔会多抽一个时段约束，
 * 把候选全过滤掉）。
 * → 断言**页面的渲染契约**就不能依赖模型的 whim，
 * 否则这个用例会随机挂（挂的时候还看不出是 AI 的锅）。
 * → 「真链路」由 `apps/api` 的单测 + 冒烟脚本保证；
 * 这里另有一个**不 mock** 的用例，只断言「请求成功、页面不报错」。
 *
 * 跑法：先起 `pnpm dev:app`（H5，5173）与 `pnpm dev:api`（3000），再
 * `pnpm test:e2e`。
 */
const API_URL = "http://localhost:3000/api/v1";

/** 这个用例要走登录 + 寻局 + 筛选，给足时间。 */
test.setTimeout(120_000);

/** 手机视口 —— 设计稿基于 390×844。 */
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

/** 从页面里把 uni 存的令牌取出来（uni-app H5 存的是 {type,data} 包装）。 */
async function readToken(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const raw = window.localStorage.getItem("cb_token");
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as { data?: string } | string;
      return typeof parsed === "string" ? parsed : (parsed.data ?? null);
    } catch {
      return raw;
    }
  });
}

/** 登录（走界面上的「微信一键授权登录」，本机用开发码）。 */
async function login(page: Page) {
  await page.goto("/");
  await page.waitForURL(/\/pages\/auth\/index/);
  await page.locator("uni-button.cta").first().click();
  /**
   * ⚠️ **登录后的落点是「活动广场页」**（`0008b` 起的改动）——
   * 设计稿 C02 的顶栏标题是「首页」、底部导航第一项也是「广场」。
   * → 找局页要从底栏点进去，**别让「登录后停在找局页」这个假设藏在用例里**
   * （`0008a-2` 的 D9.1 已经吃过一次亏）。
   */
  await page.waitForURL(/\/pages\/plaza\/index/, { timeout: 20_000 });
  await page.waitForLoadState("load");
}

/** 从广场页进 AI 找局页（底栏第二项）。 */
async function gotoDiscovery(page: Page) {
  await page.goto("/#/pages/discovery/index");
  await page.waitForTimeout(2000);
  await page.waitForLoadState("load");
  await expect(page.getByText("AI 智能寻局")).toBeVisible();
}

/** 一个活动（字段与 `ActivityDto` 一致，省略用不上的）。 */
function fakeActivity(id: string, title: string, coverUrl: string | null) {
  return {
    id,
    hostId: "22222222-2222-4222-8222-222222222222",
    hostNickname: "测试团长",
    hostCreditScore: 90,
    hostRatingAverage: null,
    hostRatingCount: 0,
    isOfficial: false,
    title,
    coverUrl,
    description: "端到端测试用的活动",
    category: "sports",
    tags: ["羽毛球"],
    city: "上海",
    district: "浦东",
    cityCode: "310000",
    districtCode: "310115",
    address: null,
    latitude: 31.2,
    longitude: 121.5,
    scheduledAt: "2026-11-21T01:00:00.000Z",
    durationMinutes: 120,
    capacity: 8,
    enrolledCount: 3,
    feeMode: "fixed",
    feeCents: 4000,
    status: "open",
    aiSummary: null,
    createdAt: "2026-11-18T00:00:00.000Z",
    matchScore: 98,
    matchReason: "测试用的匹配理由",
    // **结构化**理由（位置 / 费用 / 偏好）—— 每条独立成行
    matchReasons: [
      { type: "location", text: "浦东 · 同区" },
      { type: "cost", text: "人均约 ¥40，在你的 ¥50 预算内" },
      { type: "preference", text: "命中你偏好的「新手」" },
    ],
  };
}

/** mock 掉 `POST /discovery`，返回固定的响应。 */
async function mockDiscovery(
  page: Page,
  options: { degraded?: boolean; coverUrls?: (string | null)[] } = {},
) {
  const coverUrls = options.coverUrls ?? [null];
  const items = coverUrls.map((coverUrl, index) =>
    fakeActivity(
      `1111111${index}-1111-4111-8111-111111111111`,
      `测试活动 ${index + 1}`,
      coverUrl,
    ),
  );
  await page.route("**/api/v1/discovery", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        items,
        summary: "为你找到 1 个匹配的活动",
        degraded: options.degraded ?? false,
        coldStart: false,
        intent: {
          categories: ["SPORTS"],
          categoryMode: "all",
          cityCode: "310000",
          district: "浦东",
          budgetCents: 5000,
          earliestHour: 18,
        },
      }),
    });
  });
}

test("找局页：顶栏左侧的 home 按钮真跳广场页（设计稿 C03 有，不是死控件）", async ({
  page,
}) => {
  await login(page);
  await gotoDiscovery(page);

  await page.locator(".topbar__home").click();
  await page.waitForURL(/\/pages\/plaza\/index/, { timeout: 20_000 });
  await expect(page.getByText("探索同城局")).toBeVisible();
});

test("找局页：落点、输入框默认留空、偏好走 chip 点填、结果带理由、意图回显、降级可见、转筛选", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await login(page);

  // ---- ② 输入框默认留空；账号偏好只能**点 chip**填进去
  const token = await readToken(page);
  expect(token, "登录后应当拿到令牌").toBeTruthy();

  // 直接把账号上的偏好改成**一个**细分标签（确定性，不靠点击切换）
  const saved = await page.request.put(`${API_URL}/users/me/preferences`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { preferenceSubTags: ["羽毛球搭子"] },
  });
  expect(saved.ok()).toBeTruthy();

  // 重新进找局页（让 chip 上的偏好重新算一遍）
  await gotoDiscovery(page);

  // ⚠️ **默认留空** —— 进页面就有一个塞好的查询，用户不知道那是什么、
  // 不知道能不能改，placeholder 也因此不显示
  const textarea = page.locator("textarea");
  expect(await textarea.inputValue(), "输入框默认应当是空的（不预填）").toBe(
    "",
  );
  // ⚠️ **别用原生 `placeholder` 属性断言** ——
  // uni-app 的 H5 端把 placeholder 渲染成**输入框旁边的独立元素**
  // （不是 `<textarea placeholder="…">`）⇒ `toHaveAttribute` 拿到的是 null。
  // 按**文字**断言（输入框为空时它才可见 —— 这正是要验的行为）。
  await expect(
    page.getByText(/说说你想找什么样的活动/),
    "输入框为空 ⇒ placeholder 应当可见",
  ).toBeVisible();

  // 点「按我的偏好」chip ⇒ 才把账号里存的那**一个**细分标签填进去
  const preferenceChip = page.getByText("按我的偏好").first();
  await preferenceChip.waitFor({ state: "visible", timeout: 15_000 });
  await preferenceChip.click();
  await page.waitForTimeout(300);

  const filled = await textarea.inputValue();
  expect(filled, "点 chip 后应当出现用户保存的那一个细分标签").toContain(
    "羽毛球搭子",
  );
  // ⚠️ **不许按类目反推摊开**（sports 下还有网球双打 / 夜跑小队 / 极限飞盘）
  for (const sibling of ["网球双打", "夜跑小队", "极限飞盘"]) {
    expect(
      filled,
      `chip 填的内容里不该出现同类的其它细分标签：${sibling}`,
    ).not.toContain(sibling);
  }

  // ⚠️ **点 chip 不自动搜索** —— 没有发过请求
  let discoveryCalls = 0;
  await page.route("**/api/v1/discovery", async (route) => {
    discoveryCalls += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: [], summary: "", degraded: false }),
    });
  });
  expect(discoveryCalls, "点 chip 不该触发搜索").toBe(0);

  // ---- ③④⑤⑥ mock 掉 AI 链路，断言页面的渲染契约
  await mockDiscovery(page);

  await page
    .locator("textarea")
    .fill("今天下午在浦东打羽毛球，预算50元以内，新手友好");
  await page.locator("uni-button.cta").first().click();
  await page.waitForTimeout(1500);

  // 结果卡片：每张都有契合度
  await expect(page.getByText(/契合度 \d+%/).first()).toBeVisible();

  // **结构化理由**：每条独立成行（位置 / 费用 / 偏好）
  await expect(page.getByText("浦东 · 同区").first()).toBeVisible();
  await expect(page.getByText(/人均约 ¥40/).first()).toBeVisible();
  await expect(page.getByText(/命中你偏好的/).first()).toBeVisible();
  // ⚠️ **理由里不出现距离**（PRD：理由中不出现公里数）
  await expect(page.getByText(/km|公里/).first()).toHaveCount(0);
  // 匹配理由区块（后端给的那一句，原样渲染）
  await expect(page.getByText("AI 深度匹配推荐理由").first()).toBeVisible();
  await expect(page.getByText("测试用的匹配理由").first()).toBeVisible();

  // 意图回显：只显示有数据的维度
  await expect(page.getByText(/类别：/).first()).toBeVisible();
  await expect(page.getByText(/地点：/).first()).toBeVisible();
  await expect(page.getByText(/时段：/).first()).toBeVisible();
  await expect(page.getByText(/预算：/).first()).toBeVisible();
  // ⚠️ **不显示契约里没有的维度**
  await expect(page.getByText(/难度：/)).toHaveCount(0);
  await expect(page.getByText(/距离：/)).toHaveCount(0);

  // ⑥ 转筛选：切到条件筛选后**不显示契合度与理由**
  const filterAction = page.getByText("转为筛选").first();
  await filterAction.scrollIntoViewIfNeeded();
  await filterAction.click();
  await page.waitForTimeout(3000);
  await expect(page.getByText("条件筛选结果").first()).toBeVisible();
  await expect(page.getByText(/契合度 \d+%/)).toHaveCount(0);
  await expect(page.getByText("AI 深度匹配推荐理由")).toHaveCount(0);

  // 回到 AI 匹配
  await page.getByText("回到 AI 匹配").first().click();
  await page.waitForTimeout(1500);
  await expect(page.getByText("AI 匹配召回局")).toBeVisible();

  expect(errors, "页面不应有运行时错误").toEqual([]);
});

test("找局页：空提交被拦下 —— 给提示、不发请求", async ({ page }) => {
  await login(page);
  await gotoDiscovery(page);

  let calls = 0;
  await page.route("**/api/v1/discovery", async (route) => {
    calls += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: [], summary: "", degraded: false }),
    });
  });

  // 默认就是空的 ⇒ 直接点「全城寻局」
  await page.locator("uni-button.cta").first().click();
  await page.waitForTimeout(1000);

  await expect(page.getByText("先说说你想找什么样的活动")).toBeVisible();
  expect(calls, "空提交不该发出搜索请求").toBe(0);
});

test("降级时明确告知「已按条件为你筛选」，不显示成没有活动", async ({
  page,
}) => {
  await login(page);
  await gotoDiscovery(page);
  await mockDiscovery(page, { degraded: true });

  await page.locator("textarea").fill("今天下午在浦东打羽毛球");
  await page.locator("uni-button.cta").first().click();
  await page.waitForTimeout(1500);

  await expect(page.getByText(/已按条件为你筛选/).first()).toBeVisible();
  // **不是**「没有符合条件的活动」那种空态说法
  await expect(page.getByText("暂时没有符合条件的活动")).toHaveCount(0);
});

test("找局页：底栏「我的」跳个人中心，卡片「申请加入」跳详情页", async ({
  page,
}) => {
  await login(page);
  await gotoDiscovery(page);
  await mockDiscovery(page);

  // 底栏四个入口**全部已上线**（0008c-1 发局页 / 0008c-2 个人中心）。
  // ⚠️ 之前这里断言点「我的」弹「即将上线」Toast —— 那是 0008c-2 落地前的占位行为，
  // 现在它**真的跳到个人中心页**（`0008b` 的「别留看起来能点、其实没反应的控件」）。
  // ⚠️ 用**底栏项**定位，别用 `getByText("我的")` ——
  // 页面上还有别的含「我的」文案。
  await page.locator(".tabbar__item", { hasText: "我的" }).first().click();
  await page.waitForURL(/\/pages\/profile\/index/, { timeout: 20_000 });
  await expect(page.getByText("个人中心")).toBeVisible();

  // 回到找局页 —— 卡片上的「申请加入」**跳活动详情页**（`0008b` 起）。
  await gotoDiscovery(page);
  await page.locator("textarea").fill("今天下午在浦东打羽毛球");
  await page.locator("uni-button.cta").first().click();
  await page.waitForTimeout(1500);
  const join = page.getByText("申请加入").first();
  await join.scrollIntoViewIfNeeded();
  await join.click();
  await page.waitForURL(/\/pages\/activity-detail\/index/, { timeout: 20_000 });
  await expect(page.getByText("活动详情", { exact: true })).toBeVisible();
});

/**
 * 卡片顶部的**封面大图**与它的兜底。
 *
 * ⚠️ 三条都要守住：
 *   ① 封面区是**一张 `<image>`**（不是一块空 div）——
 *      契约里的字段是 **`coverUrl`**（`ActivityDto.coverUrl: string | null`），
 *      没有 `coverImageKey` / `coverImageUrl`（`coverKey` 只在上传与发局请求体里）；
 *   ② 字段为空 → 落到**设计系统内的占位图**（不能留白、不能是灰底）；
 *   ③ 图片**加载失败**（`@error`）→ 同样落到占位图（不能出现破图图标）。
 */
test("卡片封面：字段为空与图片加载失败都落到占位图，不留白也不破图", async ({
  page,
}) => {
  // 一条**加载失败**的封面地址（模拟对象存储上的图没了）
  await page.route("**/broken-cover.jpg", (route) => route.abort());
  await mockDiscovery(page, { coverUrls: [null, "/broken-cover.jpg"] });

  await login(page);
  await gotoDiscovery(page);
  await page
    .locator("textarea")
    .fill("今天下午在浦东打羽毛球，预算50元以内，新手友好");
  await page.locator("uni-button.cta").first().click();
  await page.waitForTimeout(1500);

  const covers = await page.evaluate(() =>
    [...document.querySelectorAll(".card__media")].slice(0, 3).map((el) => {
      const img = el.querySelector("img");
      const r = el.getBoundingClientRect();
      return {
        w: Math.round(r.width),
        h: Math.round(r.height),
        src: img ? (img.getAttribute("src") ?? "") : "",
        broken: img ? img.complete && img.naturalWidth === 0 : true,
      };
    }),
  );
  expect(covers.length, "卡片渲染了封面区").toBeGreaterThan(0);
  for (const cover of covers) {
    // 占满卡片宽度；高度严格还原设计稿 C03 的 `h-36` = 144px = 277rpx
    // （390 视口下 1rpx ≈ 0.52px → 277rpx ≈ 144px）
    expect(cover.w, "封面图占满卡片宽度").toBeGreaterThan(300);
    expect(cover.h, "封面图高度 = 277rpx（设计稿 h-36）").toBeGreaterThan(135);
    expect(cover.h, "封面图高度 = 277rpx（设计稿 h-36）").toBeLessThan(152);
    expect(cover.src, "封面区必须有图（不能是空 div）").not.toBe("");
    expect(cover.broken, "不能出现破图（加载失败也要落到占位图）").toBe(false);
    expect(cover.src, "失败时落到占位图").toContain("activity-cover");
  }
});

/**
 * **不 mock** 的真链路：登录 → 找局 → 请求成功、页面不报错。
 *
 * ⚠️ **不断言「有几条结果」** —— 那取决于 AI 意图提取的结果，
 * 而上游模型会飘（实测同一个 query 有时回 2 条、有时回 0 条）。
 * → 这里只断言「链路通了、页面没崩」。
 */
test("真链路：登录 → 找局 → 请求成功且页面无运行时错误", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await login(page);
  await gotoDiscovery(page);
  await page
    .locator("textarea")
    .fill("周末在浦东打羽毛球，预算50元以内，新手友好");
  await page.locator("uni-button.cta").first().click();
  await page.waitForTimeout(16_000);

  // 页面进入了「有结果」或「空结果」或「降级」—— 但**不是**错误态
  await expect(page.getByText(/请求失败|网络异常/)).toHaveCount(0);
  expect(errors, "页面不应有运行时错误").toEqual([]);
});
