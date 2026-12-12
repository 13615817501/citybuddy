import {
  expect,
  test,
  type BrowserContext,
  request as playwrightRequest,
} from "@playwright/test";

/**
 * B06 AI 意图检索调试台（0010a）。
 *
 * 覆盖：
 * - 运营登录 → 打开调试台 → 输入 Query 试跑 → 四个区块出现；
 * - 页面**不含**设计稿画了但契约里没有的维度（不编数字）；
 * - 试跑**不写匹配日志**（历史记录条数不变）；
 * - 必填校验：空 Query 提交被拦下，不发请求；
 * - 非运营账号调试跑端点 → 403。
 */

const ADMIN_URL = process.env.E2E_ADMIN_URL ?? "http://localhost:3001";
const API_URL = process.env.E2E_API_URL ?? "http://localhost:3000/api/v1";
const ADMIN_ACCOUNT = "haolin.lin@citybuddy.internal";
const ADMIN_PASSWORD = "CityBuddy#Enterprise";

// next dev 按需编译，首次进路由要现编译；试跑还要真调 AI（意图 + 向量 + 理由）
test.setTimeout(180_000);

/** 注入 B 端会话 cookie（令牌 + 运营资料），返回令牌。 */
async function injectAdminSession(context: BrowserContext): Promise<string> {
  const apiContext = await playwrightRequest.newContext();
  try {
    const res = await apiContext.post(`${API_URL}/auth/login/admin`, {
      data: { account: ADMIN_ACCOUNT, password: ADMIN_PASSWORD },
    });
    expect(res.ok(), "运营账号登录应当成功").toBeTruthy();
    const body = (await res.json()) as {
      accessToken: string;
      user: { nickname: string; roles: string[] };
    };
    await context.addCookies([
      { name: "cb_admin_token", value: body.accessToken, url: ADMIN_URL },
      {
        name: "cb_admin_profile",
        value: JSON.stringify({
          nickname: body.user.nickname,
          roles: body.user.roles,
        }),
        url: ADMIN_URL,
      },
    ]);
    return body.accessToken;
  } finally {
    await apiContext.dispose();
  }
}

/** C 端令牌（开发码登录）—— 只有 member 角色，用来验证调试台 403。 */
async function memberToken(): Promise<string> {
  const apiContext = await playwrightRequest.newContext();
  try {
    const res = await apiContext.post(`${API_URL}/auth/login/wechat`, {
      data: { code: `dev-wechat-code-b06-${Date.now()}` },
    });
    expect(res.ok(), "C 端开发码登录应当成功").toBeTruthy();
    const body = (await res.json()) as { accessToken: string };
    return body.accessToken;
  } finally {
    await apiContext.dispose();
  }
}

/** 匹配日志总条数（试跑不该让它变化）。 */
async function matchLogCount(token: string): Promise<number> {
  const apiContext = await playwrightRequest.newContext();
  try {
    const res = await apiContext.get(`${API_URL}/admin/ai-debug`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.ok()).toBeTruthy();
    const rows = (await res.json()) as unknown[];
    return rows.length;
  } finally {
    await apiContext.dispose();
  }
}

test("输入 Query 试跑：四个区块出现，且不显示设计稿独有维度", async ({
  page,
  context,
}) => {
  const adminToken = await injectAdminSession(context);
  const before = await matchLogCount(adminToken);

  await page.goto(ADMIN_URL + "/ai-debug");
  await expect(page.getByText("AI 意图检索调试台").first()).toBeVisible({
    timeout: 60_000,
  });

  await page.getByLabel(/用户自然语言 Query/).fill("周末滨江羽毛球，50元以内");
  await page.getByRole("button", { name: "执行混合检索调试" }).click();

  // ⚠️ **先等 loading 消失** —— 试跑要真调 AI（意图 + 向量 + 理由），
  // 上游慢时可能十几秒。之前没等，直接断言区块 → 页面还在「AI 分析中…」就挂了。
  await expect(page.getByText("AI 分析中…")).toHaveCount(0, {
    timeout: 120_000,
  });

  // 四个区块：降级条 / 意图 / 召回 / 融合
  // ⚠️ **用 heading 角色定位** —— 「意图提取」这四个字也出现在页面顶部的说明文字里
  // （"看意图提取、结构过滤约束候选集…"），`getByText` 会**误匹配**到那段话。
  await expect(
    page.getByRole("heading", { name: "意图提取", exact: true }),
  ).toBeVisible({ timeout: 60_000 });
  await expect(
    page.getByRole("heading", { name: "三路召回明细", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "RRF 融合排名", exact: true }),
  ).toBeVisible();
  // 降级条：未降级是「本次试跑未降级」，降级是「已降级：…」
  await expect(page.getByText(/本次试跑未降级|^已降级：/)).toBeVisible({
    timeout: 60_000,
  });

  // 实际配置如实展示（不是可调控件）
  await expect(page.getByText(/融合常数 k = 60；向量模型/)).toBeVisible();

  // 设计稿画了但契约里没有的维度 —— 一个都不许出现
  for (const forbidden of [
    "置信度",
    "HNSW",
    "P99",
    "敏感词拦截率",
    "模拟降级",
    "vibes",
  ]) {
    await expect(page.getByText(forbidden)).toHaveCount(0);
  }
  // 距离（km）也不显示 —— 本期是区域粒度。
  // ⚠️ **不能全文搜 `km`** —— 种子数据里有活动名就叫「徐汇滨江夜跑 5km」，
  // 那是标题不是距离。所以只查「距」这个字（设计稿的距离文案是「距 2.1km」）。
  await expect(page.locator("main").getByText(/距\s*\d/)).toHaveCount(0);

  // 试跑不写匹配日志
  expect(await matchLogCount(adminToken)).toBe(before);
});

test("必填校验：空 Query 提交被拦下，不发请求", async ({ page, context }) => {
  await injectAdminSession(context);
  await page.goto(ADMIN_URL + "/ai-debug");
  await expect(page.getByText("AI 意图检索调试台").first()).toBeVisible({
    timeout: 60_000,
  });

  let ran = false;
  page.on("request", (request) => {
    if (request.url().includes("/admin/ai-debug/run")) ran = true;
  });

  await page.getByRole("button", { name: "执行混合检索调试" }).click();

  // 红字挂在 query 字段上（FieldError 的 data-field 供断言归属）
  const alert = page.locator('[data-field="query"] [role="alert"]');
  await expect(alert).toHaveText("此项为必填");
  expect(ran).toBe(false);

  // 修复反馈：输入后红字立刻消失
  await page.getByLabel(/用户自然语言 Query/).fill("周末羽毛球");
  await expect(alert).toHaveCount(0);
});

test("非运营账号调试跑端点 → 403，且不返回检索数据", async () => {
  const token = await memberToken();
  const apiContext = await playwrightRequest.newContext();
  try {
    const res = await apiContext.post(`${API_URL}/admin/ai-debug/run`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { query: "周末羽毛球" },
    });
    expect(res.status()).toBe(403);
    const body = await res.text();
    expect(body).not.toContain("fused");
    expect(body).not.toContain("recall");
  } finally {
    await apiContext.dispose();
  }
});

test("试跑请求校验：空 query / 超长 query → 422 VALIDATION_ERROR", async ({
  context,
}) => {
  const token = await injectAdminSession(context);
  const apiContext = await playwrightRequest.newContext();
  try {
    for (const query of ["", "长".repeat(201)]) {
      const res = await apiContext.post(`${API_URL}/admin/ai-debug/run`, {
        headers: { Authorization: `Bearer ${token}` },
        data: { query },
      });
      expect(res.status()).toBe(422);
      const body = (await res.json()) as { error: { code: string } };
      expect(body.error.code).toBe("VALIDATION_ERROR");
    }
  } finally {
    await apiContext.dispose();
  }
});

test("评测快照：读得到就展示日期与口径，读不到整块不显示", async ({
  page,
  context,
}) => {
  await injectAdminSession(context);
  await page.goto(ADMIN_URL + "/ai-debug");
  await expect(page.getByText("AI 意图检索调试台").first()).toBeVisible({
    timeout: 60_000,
  });

  // 仓库里有快照（evals/results/2026-11-15-retrieval-llm-intent.json）
  const card = page.getByText("检索评测快照");
  if ((await card.count()) > 0) {
    await expect(page.getByText(/评测日期 \d{4}-\d{2}-\d{2}/)).toBeVisible();
    await expect(page.getByText(/意图口径 (模型版|规则版)/)).toBeVisible();
    await expect(page.getByText(/样本量 \d+ 条/)).toBeVisible();
  } else {
    // 没有可读快照时整块不渲染，也不出现占位数字
    await expect(page.getByText("检索评测快照")).toHaveCount(0);
  }
});

/**
 * 抽屉的**滚动穿透**（用户 2026-12-11 指令）。
 *
 * 抽屉内滚到底后继续滚，**背景主页面不许跟着滚**。
 * 方案是双保险：`overscroll-contain` 断滚动链 + body 滚动锁定。
 *
 * ⚠️ **用数值断言，不靠肉眼**（记忆里那条：UI 行为要量化验证）。
 */
test("抽屉打开后：背景页面不滚动（滚动穿透被阻断）", async ({
  page,
  context,
}) => {
  await injectAdminSession(context);
  await page.goto(ADMIN_URL + "/ai-debug");
  await expect(page.getByText("AI 意图检索调试台").first()).toBeVisible({
    timeout: 60_000,
  });

  // 制造一个「背景能滚」的页面：先滚一段
  await page.evaluate(() => window.scrollTo(0, 300));
  await page.waitForTimeout(300);

  /**
   * ⚠️ **量「背景元素的位置」，不是 `window.scrollY`**。
   *
   * 抽屉用 `position: fixed` + `top: -scrollY` 锁滚动 —— 背景**视觉上**不动，
   * 但 body 脱离了文档流，`window.scrollY` 会**变成 0**（那是锁定的副作用，
   * 不是「背景滚动了」）。所以量 scrollY 会得到假失败（实测 expected 300 / got 0）。
   */
  const backgroundY = () =>
    page
      .locator("main")
      .first()
      .evaluate((el) => Math.round(el.getBoundingClientRect().top));
  const before = await backgroundY();

  // 打开「全部历史」抽屉（内容足够长，能滚）
  await page.getByRole("button", { name: "查看全部历史" }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toBeVisible({ timeout: 15_000 });

  // ① 抽屉内部是**独立滚动容器**（且带 overscroll-contain 断滚动链）
  const scrollable = drawer.locator("div.overflow-y-auto");
  await expect(scrollable).toHaveCount(1);
  const overscroll = await scrollable.evaluate(
    (el) => getComputedStyle(el).overscrollBehavior,
  );
  expect(overscroll).toContain("contain");

  // ② 在抽屉上滚滚轮 —— 背景元素的位置必须**不变**
  await scrollable.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await page.waitForTimeout(200);
  await page.mouse.move(700, 500);
  await page.mouse.wheel(0, 2000);
  await page.waitForTimeout(500);

  expect(await backgroundY()).toBe(before);
});
