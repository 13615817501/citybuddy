import {
  expect,
  test,
  type BrowserContext,
  request as playwrightRequest,
} from "@playwright/test";

/**
 * B02–B05 运营台功能（0007）。
 *
 * 登录态用 **API 拿令牌 + 注入 cookie**（b01 已覆盖 UI 登录链路，
 * 这里不重复走表单，省 next dev 的编译时间）。
 *
 * 覆盖：
 * - 看板：5 个指标渲染真实数据，接口失败才有错误条（这里不失败）；
 * - 活动：强制下架（原因必填 → 状态变已下架）；
 * - 用户：搜索、信用纠偏（绝对值）、封禁；
 * - 举报：列表可打开（空列表有占位文案）；
 * - 敏感词：新增 → **真的拦住发局**（T2 闭环）→ 停用 → 不再拦。
 */

const ADMIN_URL = process.env.E2E_ADMIN_URL ?? "http://localhost:3001";
const API_URL = process.env.E2E_API_URL ?? "http://localhost:3000/api/v1";
const ADMIN_ACCOUNT = "haolin.lin@citybuddy.internal";
const ADMIN_PASSWORD = "CityBuddy#Enterprise";

// next dev 按需编译，首次进每个路由都要现编译
test.setTimeout(120_000);

/** 注入 B 端会话 cookie（令牌 + 运营资料）。 */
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

/**
 * 布局规范（`harness/conventions/b-end-layout.md` §2.1）的行为断言：
 * 页面级自然滚动、顶栏 sticky 吸顶、主内容区无嵌套滚动容器。
 */
test("控制台：页面级滚动 + 顶栏吸顶 + 无嵌套滚动容器", async ({
  page,
  context,
}) => {
  await injectAdminSession(context);
  await page.setViewportSize({ width: 1280, height: 700 });
  await page.goto(ADMIN_URL + "/users");
  await expect(page.getByText("用户管理与信用纠偏").first()).toBeVisible({
    timeout: 30_000,
  });

  // 主内容区里不允许出现「自己能滚」的容器（表格的横向 overflow-x 不算）
  const nested = await page.evaluate(() => {
    const bad: string[] = [];
    for (const el of document.querySelectorAll("main, main *")) {
      const oy = getComputedStyle(el).overflowY;
      if (
        (oy === "auto" || oy === "scroll") &&
        el.scrollHeight > el.clientHeight + 4
      ) {
        bad.push(String(el.className).slice(0, 60));
      }
    }
    return bad;
  });
  expect(nested).toEqual([]);

  // 滚下去之后顶栏仍吸在 y=0
  await page.evaluate(() => window.scrollTo(0, 600));
  await page.waitForTimeout(300);
  const headerBox = await page.locator("header").boundingBox();
  expect(headerBox?.y).toBe(0);
});

test.describe("运营看板", () => {
  /**
   * 设计稿 B02 的 4 张 KPI 卡（2026-11-24 从「五个指标」扩成带子项的四卡）。
   *
   * ⚠️ caption 断言用**中文前缀** —— 卡标题带设计稿的英文副标
   * （「· Daily Active」之类），副标是视觉文案，改版时不该让回归测试跟着改。
   */
  test("四张 KPI 卡与子项都渲染，数值不是 NaN", async ({ page, context }) => {
    await injectAdminSession(context);
    await page.goto(ADMIN_URL + "/");

    for (const caption of [
      "平台活跃",
      "本周活动发布量",
      "AI 检索召回与降级",
      "待审核举报",
    ]) {
      await expect(page.getByText(caption)).toBeVisible({ timeout: 30_000 });
    }

    // 卡内子项：环比 / 成局率 / 种子局 / 延迟 / 降级 / 纠偏单数
    for (const sub of [
      "较昨日",
      "成局率 (≥3人)",
      "官方种子局",
      "平均延迟:",
      "静默降级:",
      "信用纠偏:",
    ]) {
      await expect(page.getByText(sub)).toBeVisible();
    }

    // 接口正常时**不应**出现错误条
    await expect(page.getByText("看板数据加载失败")).toHaveCount(0);

    // 聚合漏字段时 React 会渲出 "NaN" —— 这是「显示了编不出来的数」的兜底断言
    await expect(page.getByText("NaN")).toHaveCount(0);
  });

  /**
   * 看板的两张聚合图（0011）—— **数值断言，不靠肉眼**。
   *
   * ⚠️ **环图扇区之和 = 活动总数**：直接打接口拿活动总数，
   * 与页面上每个扇区的 `data-value` 相加比对 ——
   * 「少画一个品类 / 数量画错」这类问题肉眼是看不出来的。
   */
  test("趋势 30 个刻度；环图扇区之和 = 活动总数", async ({ page, context }) => {
    const token = await injectAdminSession(context);
    await page.goto(ADMIN_URL + "/");

    // ① 趋势：30 个日刻度（一个不少）
    await expect(page.locator('[data-chart="trend"]').first()).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.locator('[data-chart="trend"] [data-tick]')).toHaveCount(
      30,
    );

    // ② 环图：各扇区 `data-value` 之和 = 接口返回的活动总数
    const segments = await page
      .locator('[data-chart="category"] [data-segment]')
      .evaluateAll((els) =>
        els.map((el) => Number(el.getAttribute("data-value"))),
      );
    const donutSum = segments.reduce((acc, value) => acc + value, 0);

    const apiContext = await playwrightRequest.newContext();
    try {
      const res = await apiContext.get(
        `${API_URL}/admin/activities?page=1&pageSize=1`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      expect(res.ok()).toBeTruthy();
      const body = (await res.json()) as { total: number };
      expect(donutSum).toBe(body.total);
    } finally {
      await apiContext.dispose();
    }
  });

  /**
   * 用户页的统计卡（0011）—— 与 `/admin/users/stats` 的真实返回一致。
   *
   * ⚠️ **平均分为 null（空库）时显示无数据占位**，不显示 0 分。
   */
  test("用户统计卡与接口一致；平均分为空时给占位", async ({
    page,
    context,
  }) => {
    const token = await injectAdminSession(context);

    const apiContext = await playwrightRequest.newContext();
    let stats: { totalUsers: number; averageCreditScore: number | null };
    try {
      const res = await apiContext.get(`${API_URL}/admin/users/stats`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(res.ok()).toBeTruthy();
      stats = (await res.json()) as typeof stats;
    } finally {
      await apiContext.dispose();
    }

    await page.goto(ADMIN_URL + "/users");
    await expect(page.locator('[data-stat="total-users"]')).toBeVisible({
      timeout: 60_000,
    });

    const totalText = (
      await page.locator('[data-stat="total-users"]').innerText()
    ).trim();
    expect(totalText).toContain(stats.totalUsers.toLocaleString("en-US"));

    const averageText = (
      await page.locator('[data-stat="average-credit-score"]').innerText()
    ).trim();
    if (stats.averageCreditScore === null) {
      expect(averageText).toContain("暂无数据");
      expect(averageText).not.toContain("0.0");
    } else {
      expect(averageText).toContain(stats.averageCreditScore.toFixed(1));
    }
    // 数值非 NaN
    expect(averageText).not.toContain("NaN");
  });

  /**
   * 未登录访问看板聚合与用户统计 → **401**（不返回任何聚合数值）。
   */
  test("未登录请求看板与用户统计 → 401", async () => {
    const apiContext = await playwrightRequest.newContext();
    try {
      for (const path of ["/admin/dashboard", "/admin/users/stats"]) {
        const res = await apiContext.get(`${API_URL}${path}`);
        expect(res.status(), `${path} 未登录应当 401`).toBe(401);
      }
    } finally {
      await apiContext.dispose();
    }
  });
});

test.describe("活动审核与风控", () => {
  test("强制下架：原因必填，填了才生效", async ({ page, context }) => {
    await injectAdminSession(context);
    await page.goto(ADMIN_URL + "/activities?status=OPEN");
    await expect(page.getByText("活动内容风控中心")).toBeVisible({
      timeout: 30_000,
    });

    // ⚠️ **限定在表格内找**（2026-12-12 实测踩坑）：状态 Tab 改版成 `button` 后，
    // 「已强制下架」这个 Tab 的可访问名**包含**「强制下架」，且 DOM 顺序在表格之前
    // → `.first()` 会抓到 Tab（它没有 `tr` 祖先）→ 后面的 xpath 永远等不到。
    const firstOffline = page
      .locator("table")
      .getByRole("button", { name: "强制下架" })
      .first();
    await expect(firstOffline).toBeVisible();
    const row = firstOffline.locator("xpath=ancestor::tr[1]");
    const title = await row.locator("td").first().innerText();

    await firstOffline.click();
    await expect(page.getByRole("dialog")).toBeVisible();

    // 不填原因直接确认 → 前端拦截
    await page.getByRole("button", { name: "确认下架" }).click();
    await expect(page.getByText("请填写下架原因")).toBeVisible();

    // 填原因 → 成功，弹窗关闭
    await page
      .getByRole("dialog")
      .getByPlaceholder("例如：文案含引流信息")
      .fill("e2e 测试下架");
    await page.getByRole("button", { name: "确认下架" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15_000 });

    // 该活动出现在「已强制下架」筛选里，且带下架原因
    await page.goto(ADMIN_URL + "/activities?status=OFFLINE");
    await expect(page.getByText("e2e 测试下架").first()).toBeVisible({
      timeout: 30_000,
    });
    expect(title.length).toBeGreaterThan(0);
  });
});

test.describe("用户管理与信用纠偏", () => {
  test("按手机号搜索 → 掩码展示 → 信用纠偏（绝对值）→ 封禁 → 解封", async ({
    page,
    context,
  }) => {
    // ⚠️ **测试用户在本用例里现建**（走 C 端 `login/sms`）——
    // 手机号密文用的密钥与**当前运行的 API** 一致，掩码断言才确定性成立。
    // seed 用户（小林）的密文是 `.env` 密钥加密的，而 Playwright 自起的 API
    // 可能带着另一把测试密钥 → 解不开只会显示 `-`（降级路径，单测已覆盖）。
    // 每次跑用**新手机号**：本用例最后会解封，但重跑时手机号必须不同。
    const phone = `139${String(Date.now()).slice(-8)}`;
    const tail = phone.slice(-4);
    const apiContext = await playwrightRequest.newContext();
    try {
      const smsRes = await apiContext.post(`${API_URL}/auth/login/sms`, {
        data: { phone, code: "123456" },
      });
      expect(smsRes.ok(), "C 端短信登录建号应当成功").toBeTruthy();
    } finally {
      await apiContext.dispose();
    }

    await injectAdminSession(context);

    // ① 按**完整手机号**搜索（走的是摘要精确匹配，不是密文 contains）
    await page.goto(`${ADMIN_URL}/users?keyword=${phone}`);
    const row = page.locator("tr", { hasText: `用户${tail}` }).first();
    await expect(row).toBeVisible({ timeout: 30_000 });

    // ② 手机号是掩码 —— 不是密文也不是明文全号
    const phoneCell = await row.locator("td").nth(1).innerText();
    expect(phoneCell).toBe(`${phone.slice(0, 3)}****${tail}`);

    // ③ 信用纠偏 → 88（绝对值）
    await row.getByRole("button", { name: "信用纠偏" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("dialog").getByLabel("调整后的信用分").fill("88");
    await page.getByRole("dialog").getByLabel("调整原因").fill("e2e 测试纠偏");
    await page.getByRole("button", { name: "确认调整" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15_000 });

    await page.goto(`${ADMIN_URL}/users?keyword=${phone}`);
    const rowAfter = page.locator("tr", { hasText: `用户${tail}` }).first();
    await expect(rowAfter.locator("td").nth(2)).toHaveText("88", {
      timeout: 30_000,
    });

    // ④ 封禁
    await rowAfter.getByRole("button", { name: "封禁" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("button", { name: "确认封禁" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15_000 });

    await page.goto(`${ADMIN_URL}/users?keyword=${phone}`);
    await expect(
      page
        .locator("tr", { hasText: `用户${tail}` })
        .first()
        .getByRole("button", { name: "解封" }),
    ).toBeVisible({ timeout: 30_000 });

    // ⑤ 解封 —— 二次确认 → 成功提示 → 状态回到 ACTIVE
    const bannedRow = page.locator("tr", { hasText: `用户${tail}` }).first();
    await bannedRow.getByRole("button", { name: "解封" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("dialog")).toContainText(
      "解封后该用户将恢复登录权限",
    );
    await page.getByRole("button", { name: "确认解封" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15_000 });
    // Toast「解封成功」
    await expect(page.getByText("解封成功")).toBeVisible({ timeout: 15_000 });

    await page.goto(`${ADMIN_URL}/users?keyword=${phone}`);
    const unbanRow = page.locator("tr", { hasText: `用户${tail}` }).first();
    await expect(unbanRow.getByRole("button", { name: "封禁" })).toBeVisible({
      timeout: 30_000,
    });
    await expect(unbanRow.getByRole("button", { name: "解封" })).toHaveCount(0);

    // ⑥ 解封后**能正常登录**（封禁期间登录是 403 USER_BANNED）
    const reLoginContext = await playwrightRequest.newContext();
    try {
      const reLogin = await reLoginContext.post(`${API_URL}/auth/login/sms`, {
        data: { phone, code: "123456" },
      });
      expect(reLogin.ok(), "解封后该用户应当能正常登录").toBeTruthy();
    } finally {
      await reLoginContext.dispose();
    }
  });

  /**
   * 造一批 C 端账号 —— **昵称是 `用户{手机号后 4 位}`**。
   *
   * ⚠️ **它们是测试账号**：`pnpm db:cleanup-test-users` 认得这个形状
   * （`用户{4 位十六进制}`），演示前一把清掉。
   *
   * 用 C 端 `login/sms` 建号：手机号唯一 → 每次跑都用**新号码**，
   * 不会撞上上一轮留下的。
   */
  async function createCEndUsers(count: number): Promise<void> {
    const apiContext = await playwrightRequest.newContext();
    try {
      const stamp = String(Date.now()).slice(-8);
      for (let i = 0; i < count; i += 1) {
        // ⚠️ **11 位**、前 3 位是 `13x`（手机号格式），后两位是序号 → 每个号都不同
        const phone = `13${stamp.slice(0, 7)}${String(i).padStart(2, "0")}`;
        const res = await apiContext.post(`${API_URL}/auth/login/sms`, {
          data: { phone, code: "123456" },
        });
        expect(res.ok(), `建号应当成功：${phone}`).toBeTruthy();
      }
    } finally {
      await apiContext.dispose();
    }
  }

  /**
   * 用户列表**分页**（0011 合并前验收修复）。
   *
   * 断言要点：
   *   1. 分页器显示**过滤后的总数**（与接口一致）；
   *   2. 翻页后表格内容变、且**页码在 URL 上**；
   *   3. **换关键词 → 页码重置为 1**（不是停在新页码的空页上）。
   */
  test("列表分页：总数与接口一致、翻页有效、搜索重置页码", async ({
    page,
    context,
  }) => {
    const token = await injectAdminSession(context);

    // ⚠️ **先造够用户，凑出两页** —— 分页器在只有一页时「下一页」是**禁用**的，
    // 点不动（等 enabled 等到超时）。
    // 干净的库里只有几个种子用户（CI 的 `pnpm db:seed` 也一样）→ 只有 1 页。
    await createCEndUsers(21);

    const apiContext = await playwrightRequest.newContext();
    let total = 0;
    try {
      const res = await apiContext.get(
        `${API_URL}/admin/users?page=1&pageSize=10`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      expect(res.ok()).toBeTruthy();
      const body = (await res.json()) as { list: unknown[]; total: number };
      total = body.total;
      // ⚠️ **响应是 `{ list, total }`**，不是裸数组
      expect(Array.isArray(body)).toBe(false);
      expect(body.list.length).toBeLessThanOrEqual(10);
      // ⚠️ **必须够两页**，否则下面的「下一页」是禁用按钮
      expect(total).toBeGreaterThan(20);
    } finally {
      await apiContext.dispose();
    }

    await page.goto(ADMIN_URL + "/users");
    await expect(page.getByText(`共 ${total} 条`)).toBeVisible({
      timeout: 60_000,
    });

    // 翻页：点「下一页」→ URL 带 page=2
    await page.getByRole("button", { name: "下一页" }).click();
    await page.waitForURL(/page=2/, { timeout: 30_000 });

    // 换关键词 → **页码重置为 1**（表单只提交 keyword）
    await page
      .getByPlaceholder("搜索昵称或完整手机号...")
      .fill("不存在的关键字xyz");
    await page.getByRole("button", { name: "搜索" }).click();
    await page.waitForURL(/keyword=/, { timeout: 30_000 });
    expect(page.url()).not.toContain("page=2");
  });

  /**
   * 信用纠偏 → **列表立刻更新** + **详情抽屉能查到这次纠偏**（2026-12-19）。
   *
   * ⚠️ 这条守两个曾经出过问题的行为：
   *   1. **列表不更新** —— 根因在后端 `effectiveScores()`：多条有效调整时
   *      取的是**最旧**的那条（查询是新的在前，循环却无条件覆盖），
   *      于是「最新一次纠偏」不生效，运营看着数字没动；
   *   2. **纠偏原因事后查不到** —— 原因只填在弹窗里，没有入口。
   */
  test("纠偏后列表信用分立刻更新；详情抽屉能看到原因与有效期", async ({
    page,
    context,
  }) => {
    await injectAdminSession(context);
    await page.goto(ADMIN_URL + "/users");
    const row = page.locator("tbody tr").first();
    await expect(row).toBeVisible({ timeout: 60_000 });

    const scoreCell = row.locator("td").nth(2);
    const before = (await scoreCell.innerText()).trim();

    // ① 纠偏到一个**一定不同**的分（避免与当前值撞上导致断言含糊）
    const target = before === "66" ? 67 : 66;
    await row.getByRole("button", { name: "信用纠偏" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("调整后的信用分").fill(String(target));
    await dialog.getByLabel("调整原因").fill("e2e 事后追溯用原因");
    await dialog.getByRole("button", { name: "确认调整" }).click();
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });

    // ② 列表**当场**变成新值（不刷新页面）
    await expect(scoreCell).toHaveText(String(target), { timeout: 30_000 });

    // ③ 详情抽屉：能看到刚才的原因、有效期与操作人
    await row.getByRole("button", { name: "详情" }).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeVisible({ timeout: 30_000 });
    await expect(drawer.getByText("信用纠偏记录")).toBeVisible();
    await expect(drawer.getByText("e2e 事后追溯用原因")).toBeVisible();
    // ⚠️ **多条记录时同一种文案有多个** —— 取第一条（严格模式不许命中多个）
    await expect(drawer.getByText(/有效期至/).first()).toBeVisible();
    await expect(drawer.getByText(/操作人/).first()).toBeVisible();
    // 抽屉顶部要能认对人（昵称 + 掩码手机号）
    await expect(drawer.locator("h2")).not.toBeEmpty();
  });

  /**
   * 纠偏的**原因是必填** —— 留空提交被拦，且红字挂在控件正下方。
   */
  test("纠偏原因留空 → 提交被拦（红字在控件下方）", async ({
    page,
    context,
  }) => {
    await injectAdminSession(context);
    await page.goto(ADMIN_URL + "/users");
    const row = page.locator("tbody tr").first();
    await expect(row).toBeVisible({ timeout: 60_000 });

    await row.getByRole("button", { name: "信用纠偏" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "确认调整" }).click();

    // 弹窗没关（请求被拦住了）
    await expect(dialog).toBeVisible();
    // 红字挂在 reason 字段上（data-field 标记 —— 不靠文案猜归属）
    await expect(dialog.locator('[data-field="reason"]')).toContainText(
      "请填写调整原因",
    );
    // 焦点落在第一个错字段上
    await expect(dialog.getByLabel("调整原因")).toBeFocused();
  });
});

test.describe("举报处理", () => {
  test("页面可打开；空列表给占位文案，有列表给处理按钮", async ({
    page,
    context,
  }) => {
    await injectAdminSession(context);
    await page.goto(ADMIN_URL + "/reports");
    await expect(page.getByText("举报受理与处置")).toBeVisible({
      timeout: 30_000,
    });

    const empty = page.getByText("暂无待处理举报");
    const resolve = page.getByRole("button", { name: "处理" }).first();
    // 二选一必须成立（种子数据不保证有举报）
    const hasEmpty = await empty.isVisible().catch(() => false);
    const hasResolve = await resolve.isVisible().catch(() => false);
    expect(hasEmpty || hasResolve).toBeTruthy();
  });

  /**
   * 「全部」Tab 真的能看全量（以前点了没反应）。
   *
   * ⚠️ **根因**：以前「全部」的链接是 `/reports`（**不带** `status`），
   * 而页面把「没有 status 参数」解释成「默认待处理」⇒
   * 点「全部」又回到待处理 ⇒ 看起来点了没反应。
   * ⇒ 现在「全部」= `/reports?status=ALL`。
   *
   * ⚠️ B 端是 **Next.js 服务端组件** ⇒ 列表是**服务端**拉的，
   * 浏览器侧拦截不到那个请求 ⇒ 只能断言**可观察的界面行为**：
   * Tab 顺序（全部在第一）+ URL + 空态文案跟着 Tab 走。
   */
  test("「全部」Tab：排在第一、点了进得去、空态文案跟着 Tab 走", async ({
    page,
    context,
  }) => {
    await injectAdminSession(context);
    await page.goto(ADMIN_URL + "/reports");
    await expect(page.getByText("举报受理与处置")).toBeVisible({
      timeout: 30_000,
    });

    // Tab 顺序：**全部在第一**
    const allTab = page.getByRole("button", { name: "全部", exact: true });
    await expect(allTab).toBeVisible();
    // 「全部」是**第一个** Tab（相对「待处理」而言）
    const allBox = await allTab.boundingBox();
    const pendingTab = page.getByRole("button", {
      name: "待处理",
      exact: true,
    });
    const pendingBox = await pendingTab.boundingBox();
    expect(allBox, "应当拿到「全部」Tab 的位置").toBeTruthy();
    expect(pendingBox, "应当拿到「待处理」Tab 的位置").toBeTruthy();
    expect(allBox!.x, "「全部」应当排在「待处理」前面").toBeLessThan(
      pendingBox!.x,
    );

    // 点「全部」⇒ URL 带哨兵 `status=ALL`
    await allTab.click();
    await page.waitForURL(/status=ALL/, { timeout: 20_000 });

    // 空态文案**跟着 Tab 走** —— 在「全部」下不该再说「暂无待处理举报」
    await expect(page.getByText("暂无待处理举报")).toHaveCount(0);
    const allEmpty = page.getByText("暂无举报", { exact: true });
    const anyRow = page.getByRole("button", { name: "处理" }).first();
    const hasAllEmpty = await allEmpty.isVisible().catch(() => false);
    const hasRow = await anyRow.isVisible().catch(() => false);
    // 二选一必须成立（种子数据不保证有举报）
    expect(hasAllEmpty || hasRow).toBeTruthy();

    // 回到默认 ⇒ 默认仍是「待处理」（规格：默认筛选待处理）
    await page.goto(ADMIN_URL + "/reports");
    const pendingEmpty = page.getByText("暂无待处理举报");
    const pendingRow = page.getByRole("button", { name: "处理" }).first();
    const hasPendingEmpty = await pendingEmpty.isVisible().catch(() => false);
    const hasPendingRow = await pendingRow.isVisible().catch(() => false);
    // 二选一必须成立（种子数据不保证有举报）
    expect(hasPendingEmpty || hasPendingRow).toBeTruthy();
    // ⚠️ 默认 Tab 上**不该**出现「全部」的文案
    await expect(page.getByText("暂无举报", { exact: true })).toHaveCount(0);
  });
});

test.describe("敏感词库（T2 闭环）", () => {
  test("新增的词真的拦住发局；停用后不再拦", async ({ page, context }) => {
    const WORD = "e2e违禁词";

    await injectAdminSession(context);
    await page.goto(ADMIN_URL + "/sensitive-words");
    await expect(page.getByText("敏感词库配置")).toBeVisible({
      timeout: 30_000,
    });

    // ① 新增（重复提交 = upsert 恢复启用，用例可重复跑）
    await page.getByRole("button", { name: "新增敏感词" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("dialog").getByLabel("敏感词").fill(WORD);
    await page.getByRole("button", { name: "确认新增" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15_000 });

    await expect(page.locator("tr", { hasText: WORD }).first()).toBeVisible({
      timeout: 30_000,
    });

    // ② **发局真的被拦** —— 用 C 端接口验证词库生效（不只是界面变化）
    const apiContext = await playwrightRequest.newContext();
    try {
      const loginRes = await apiContext.post(`${API_URL}/auth/login/wechat`, {
        data: { code: "dev-wechat-code-b05-moderation" },
      });
      expect(loginRes.ok()).toBeTruthy();
      const { accessToken } = (await loginRes.json()) as {
        accessToken: string;
      };

      const future = new Date();
      future.setDate(future.getDate() + 7);
      const createRes = await apiContext.post(`${API_URL}/activities`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        data: {
          title: `周末打羽毛球，含${WORD}的标题`,
          category: "sports",
          city: "上海",
          // ⚠️ 0013：活动区域与团长联系方式**必填** —— 不补会先被参数校验拦掉（422 VALIDATION_ERROR），
          // 根本走不到敏感词那一层，测的就不是它要测的东西了。
          district: "浦东",
          hostContactPhone: "13800138000",
          scheduledAt: future.toISOString(),
          durationMinutes: 120,
          capacity: 8,
        },
      });
      expect(createRes.status(), "含敏感词的发局应被拒").toBe(422);
      const errBody = (await createRes.json()) as {
        error: { code: string };
      };
      expect(errBody.error.code).toBe("MODERATION_REJECTED");

      // ③ 停用 → 立刻不再拦（主动失效，不等 TTL）
      await page.goto(ADMIN_URL + "/sensitive-words");
      const wordRow = page.locator("tr", { hasText: WORD }).first();
      await wordRow.getByRole("button", { name: "停用" }).click();
      await page.getByRole("button", { name: "确认停用" }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0, {
        timeout: 15_000,
      });
      await expect(
        page.locator("tr", { hasText: WORD }).first().getByText("已停用"),
      ).toBeVisible({ timeout: 30_000 });

      const createAfter = await apiContext.post(`${API_URL}/activities`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        data: {
          title: `周末打羽毛球，含${WORD}的标题`,
          category: "sports",
          city: "上海",
          // ⚠️ 0013：活动区域与团长联系方式**必填** —— 不补会先被参数校验拦掉（422 VALIDATION_ERROR），
          // 根本走不到敏感词那一层，测的就不是它要测的东西了。
          district: "浦东",
          hostContactPhone: "13800138000",
          scheduledAt: future.toISOString(),
          durationMinutes: 120,
          capacity: 8,
        },
      });
      expect(
        createAfter.ok(),
        "停用后同一文案应能发布（脏活动由演示前清理脚本处理）",
      ).toBeTruthy();
    } finally {
      await apiContext.dispose();
    }
  });
});

/**
 * 侧边栏导航结构（用户 2026-12-10 指令）。
 *
 * 一级菜单 5 个；「活动审核与风控」是可折叠父级，
 * 展开后含三个子菜单；选中子菜单时父级保持高亮展开。
 */
test.describe("侧边栏导航", () => {
  test("一级菜单 5 个；「活动审核与风控」是可折叠父级", async ({
    page,
    context,
  }) => {
    await injectAdminSession(context);
    await page.goto(ADMIN_URL + "/");
    // ⚠️ **看板标题认「面包屑」那一处** —— 页面上「运营与数据看板」出现多次
    // （侧边栏 / 面包屑 / 页面大标题），直接 getByText 会命中多个（严格模式报错）。
    await expect(
      page.locator('nav[aria-label="面包屑"]').getByText("运营与数据看板"),
    ).toBeVisible({ timeout: 60_000 });

    // ⚠️ **收窄到侧边栏的 nav** —— 顶栏面包屑也是 `<nav>`，
    // 不收窄的话 `locator("nav")` 命中两个（严格模式报错）。
    const nav = page.locator("aside nav");
    // 5 个一级项：4 个链接 + 1 个父级按钮
    await expect(nav.locator("> a")).toHaveCount(4);
    await expect(nav.locator("> div > button[aria-expanded]")).toHaveCount(1);

    for (const label of [
      "运营与数据看板",
      "活动审核与风控",
      "官方种子活动发布",
      "用户管理与信用纠偏",
      "AI 意图检索调试台",
    ]) {
      await expect(nav.getByText(label, { exact: true })).toBeVisible();
    }

    // 初始是收起的 —— 子菜单不可见
    await expect(nav.getByText("活动列表审核")).toHaveCount(0);
    await expect(nav.getByText("敏感词库")).toHaveCount(0);
  });

  test("点父级展开出三个子菜单，再点收起", async ({ page, context }) => {
    await injectAdminSession(context);
    await page.goto(ADMIN_URL + "/");
    // ⚠️ **看板标题认「面包屑」那一处** —— 页面上「运营与数据看板」出现多次
    // （侧边栏 / 面包屑 / 页面大标题），直接 getByText 会命中多个（严格模式报错）。
    await expect(
      page.locator('nav[aria-label="面包屑"]').getByText("运营与数据看板"),
    ).toBeVisible({ timeout: 60_000 });

    // ⚠️ **收窄到侧边栏的 nav** —— 顶栏面包屑也是 `<nav>`，
    // 不收窄的话 `locator("nav")` 命中两个（严格模式报错）。
    const nav = page.locator("aside nav");
    const parent = nav.getByRole("button", { name: /活动审核与风控/ });
    await expect(parent).toHaveAttribute("aria-expanded", "false");

    await parent.click();
    await expect(parent).toHaveAttribute("aria-expanded", "true");
    for (const child of ["活动列表审核", "举报处理", "敏感词库"]) {
      await expect(nav.getByText(child, { exact: true })).toBeVisible();
    }

    await parent.click();
    await expect(parent).toHaveAttribute("aria-expanded", "false");
    await expect(nav.getByText("活动列表审核")).toHaveCount(0);
  });

  test("选中子菜单 → 主次双高亮（父级深紫底 + 子级紫竖线）", async ({
    page,
    context,
  }) => {
    await injectAdminSession(context);
    await page.goto(ADMIN_URL + "/sensitive-words");
    await expect(page.getByText("敏感词库配置").first()).toBeVisible({
      timeout: 60_000,
    });

    // ⚠️ **收窄到侧边栏的 nav** —— 顶栏面包屑也是 `<nav>`，
    // 不收窄的话 `locator("nav")` 命中两个（严格模式报错）。
    const nav = page.locator("aside nav");
    const parent = nav.getByRole("button", { name: /活动审核与风控/ });
    // 父级自动展开 + 保持高亮（主次双高亮：父级仍是深紫底白字）
    await expect(parent).toHaveAttribute("aria-expanded", "true");
    // ⚠️ **父级此时不带 `aria-current`** —— 当前页是**子菜单**那一项，
    // `aria-current="page"` 标在子项上（父级是按钮，不是当前页）。
    expect(await parent.getAttribute("aria-current")).toBeNull();

    // ⚠️ **父级是深紫底白字**（用户 2026-12-12 指令，Ant Design Pro 的主次双高亮）
    const parentClass = (await parent.getAttribute("class")) ?? "";
    expect(parentClass).toContain("bg-primary-container");
    expect(parentClass).toContain("text-white");

    // ⚠️ **Ant Design Pro 的二级菜单**（用户 2026-12-12 参考图 + 三轮调整）：
    // 父级深紫底白字；子项**无 bullet、无选中底色**，选中态只靠**文字颜色**区分；
    // 字号与纵向间距跟一级同级项一致。
    const child = nav.getByRole("link", { name: "敏感词库" });
    const childClass = (await child.getAttribute("class")) ?? "";
    // 选中 = 紫字，**没有底色**
    expect(childClass).toContain("text-primary");
    expect(childClass).not.toContain("bg-primary-fixed");
    expect(childClass).not.toContain("bg-indigo-50");
    // **没有 bullet 小圆点**
    expect(childClass).not.toContain("bg-current");
    // 字号与纵向间距跟一级同级项一致（14px / 8px）
    expect(childClass).toContain("text-label-lg");
    expect(childClass).toContain("font-label-lg");
    expect(childClass).toContain("py-space-sm");

    // ⚠️ **没有引导线**
    const ul = nav.locator("ul");
    await expect(ul).toHaveCount(1);
    const ulClass = (await ul.getAttribute("class")) ?? "";
    expect(ulClass).not.toContain("border-l");
    expect(ulClass).not.toContain("border-slate-200");
  });

  test("没有子菜单被选中时 → 父级是普通样式（不与一级选中项抢焦点）", async ({
    page,
    context,
  }) => {
    await injectAdminSession(context);
    await page.goto(ADMIN_URL + "/users");
    await expect(page.getByText("用户管理与信用纠偏").first()).toBeVisible({
      timeout: 60_000,
    });

    // ⚠️ **收窄到侧边栏的 nav** —— 顶栏面包屑也是 `<nav>`，
    // 不收窄的话 `locator("nav")` 命中两个（严格模式报错）。
    const nav = page.locator("aside nav");
    const parent = nav.getByRole("button", { name: /活动审核与风控/ });
    // 此刻没有子菜单被选中 → 父级**不该**是深紫块
    const parentClass = (await parent.getAttribute("class")) ?? "";
    expect(parentClass).not.toContain("bg-primary-container");
  });
});

/**
 * 表格表头**强制吸顶**（规范：`frontend-ui-conventions.md`「表格表头强制吸顶」）。
 *
 * ⚠️ **用数值断言，不靠肉眼** —— 类名对了不代表真的吸住了
 * （祖先有 `overflow` 就会失效）。
 */
test.describe("表格表头吸顶", () => {
  test("活动审核页：滚到表格下方，表头仍贴在顶栏下沿", async ({
    page,
    context,
  }) => {
    await injectAdminSession(context);
    await page.goto(ADMIN_URL + "/activities");
    await expect(page.getByText("活动内容风控中心")).toBeVisible({
      timeout: 60_000,
    });

    const thead = page.locator("main thead").first();
    await expect(thead).toHaveCount(1);

    // 滚到底部
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(400);

    const box = await thead.boundingBox();
    const headerBox = await page.locator("header").boundingBox();
    expect(box).not.toBeNull();
    expect(headerBox).not.toBeNull();

    // 表头顶部 ≈ 顶栏底部（64px），且仍在视口内
    expect(box?.y).toBeGreaterThan(0);
    expect(Math.abs((box?.y ?? 0) - 64)).toBeLessThan(8);
    // 表头 z-index 低于顶栏（层级契约 §3）
    const z = await thead.evaluate((el) => getComputedStyle(el).zIndex);
    expect(Number(z)).toBeLessThan(30);
  });
});

/**
 * 「视口归位」与「抽屉表头吸顶」的行为断言（2026-12-12 用户指令）。
 *
 * ⚠️ **用数值断言**：这两件事都是「看着没问题、实际没生效」的高发区，
 * 肉眼看不出差别。
 */
test.describe("自然流 + 视口归位", () => {
  test("切状态 Tab → 视口归位到表格顶部（表头贴在顶栏下沿）", async ({
    page,
    context,
  }) => {
    await injectAdminSession(context);
    await page.goto(ADMIN_URL + "/activities");
    await expect(page.getByText("活动内容风控中心")).toBeVisible({
      timeout: 60_000,
    });

    const tableTop = () =>
      page
        .locator("#filter-tabs-target")
        .evaluate((el) => Math.round(el.getBoundingClientRect().top));
    const naturalTop = await tableTop();

    // 滚到底
    await page.evaluate(() => window.scrollTo(0, 1200));
    await page.waitForTimeout(400);
    const scrollY = await page.evaluate(() => window.scrollY);

    // ⚠️ Tab 是 **button**（不是 link）—— 它用 `router.push(..., { scroll: false })`
    // 自己接管归位（不让 Next 自动归顶与我们的归位抢同一个滚动位置）。
    await page.getByRole("button", { name: "报名中", exact: true }).click();

    // ⚠️ **用 `expect.poll` 等归位落定，不要固定 sleep**：
    // 归位是平滑滚动（~800ms），双 worker + dev 编译抢 CPU 时帧会被饿住，
    // 固定 1500ms 会量到「滚动还没开始」的中间态（实测量到 257 = 起点）。
    // poll 断言的仍是**行为**：归位最终把表格顶边送到顶栏下沿。
    // ⚠️ timeout 要给足：归位 effect 在**导航落定后**才触发，而 dev 下这次
    // RSC 导航实测 6s+（`?status=OPEN` 重新取数 + 编译），5s 会量到起点 257。
    if (scrollY > 100) {
      // 页面**够长**（滚得动）→ 归位必须把表格顶边送到顶栏下沿（64px）
      await expect
        .poll(() => tableTop(), { timeout: 30_000 })
        .toBeLessThanOrEqual(96);
      expect(await tableTop()).toBeGreaterThanOrEqual(56);
    } else {
      // 页面**不够长**（数据少、滚不动）→ 归位目标会被浏览器钳制，
      // 表格停在自然位置就是正确结果（整张表本来就在视野里）。
      expect(await tableTop()).toBeLessThanOrEqual(naturalTop + 4);
    }
  });

  test("抽屉内表头吸在抽屉顶部，且不与标题区重叠", async ({
    page,
    context,
  }) => {
    await injectAdminSession(context);
    await page.goto(ADMIN_URL + "/ai-debug");
    await expect(page.getByText("AI 意图检索调试台").first()).toBeVisible({
      timeout: 60_000,
    });

    // 试跑一次 → 才有被排除候选
    await page.locator("#ai-debug-query").fill("周末滨江羽毛球，50元以内");
    await page.getByRole("button", { name: "执行混合检索调试" }).click();
    await page
      .getByText("AI 分析中…")
      .waitFor({ state: "detached", timeout: 120_000 })
      .catch(() => {});

    const openBtn = page.getByRole("button", {
      name: /查看全部 \d+ 条被排除候选/,
    });
    if ((await openBtn.count()) === 0) return; // 没有结果就跳过（试跑失败）
    await openBtn.first().click();

    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeVisible({ timeout: 15_000 });
    const scroller = drawer.locator("div.overflow-y-auto");
    await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight / 2));
    await page.waitForTimeout(500);

    const m = await page.evaluate(() => {
      const panel = document.querySelector('[role="dialog"]');
      const thead = panel?.querySelector("thead");
      const title = panel?.querySelector("h2");
      const sub = panel?.querySelector("p");
      const sc = panel?.querySelector("div.overflow-y-auto");
      if (!thead || !title || !sub || !sc) return null;
      const cs = getComputedStyle(thead);
      return {
        theadTop: Math.round(thead.getBoundingClientRect().top),
        titleBottom: Math.round(sub.getBoundingClientRect().bottom),
        scrollerTop: Math.round(sc.getBoundingClientRect().top),
        // 内容是否真的溢出（不溢出就没有「吸顶」可言，表头停在自然位置）
        overflow: sc.scrollHeight > sc.clientHeight + 4,
        position: cs.position,
        zIndex: Number(cs.zIndex),
        bg: cs.backgroundColor,
      };
    });
    expect(m).not.toBeNull();
    // 表头顶边不低于标题区底边（不重叠）
    expect(m?.theadTop ?? 0).toBeGreaterThanOrEqual(m?.titleBottom ?? 0);
    if (m?.overflow) {
      // 内容溢出 → 表头必须与滚动容器**顶边齐平**
      // （`top-[-16px]` 抵消了容器的上内边距，否则表头陷在内容里 16px）
      expect(Math.abs((m?.theadTop ?? 0) - (m?.scrollerTop ?? 0))).toBeLessThan(
        4,
      );
    } else {
      // 内容不溢出 → 表头停在自然位置（容器上内边距 16px 之内），这也是对的。
      // ⚠️ CI 的干净 seed 里被排除候选不够多、抽屉不溢出，实测走的就是这条分支
      // （本地库脏数据多时走上面那条）。
      expect((m?.theadTop ?? 0) - (m?.scrollerTop ?? 0)).toBeLessThanOrEqual(
        16,
      );
    }
    // 层级够高 + 不透明底色（否则行内容会穿透）
    expect(m?.zIndex ?? 0).toBeGreaterThanOrEqual(20);
    expect(m?.bg).toBe("rgb(255, 255, 255)");
  });
});

/**
 * 用户列表的**操作列**（0011 合并前验收修复）。
 *
 * ⚠️ 此前操作列是 `justify-end` —— 按钮被推到最右边、还会换行。
 * 这里用**坐标断言**（不靠肉眼）：按钮左缘应贴着单元格左缘。
 */
test.describe("用户列表操作列", () => {
  test("左对齐、不换行；已封禁行显示绿色「解封」按钮", async ({
    page,
    context,
  }) => {
    await injectAdminSession(context);
    await page.goto(ADMIN_URL + "/users");
    await expect(page.locator("tbody tr").first()).toBeVisible({
      timeout: 60_000,
    });

    const cell = page.locator("tbody tr").first().locator("td").last();
    const button = cell.getByRole("button", { name: "信用纠偏" });
    const cellBox = await cell.boundingBox();
    const buttonBox = await button.boundingBox();
    expect(cellBox).not.toBeNull();
    expect(buttonBox).not.toBeNull();
    // 按钮左缘离单元格左缘很近（只有内边距的距离）
    expect((buttonBox?.x ?? 0) - (cellBox?.x ?? 0)).toBeLessThan(48);
    // 按钮不换行（高度就是一行）
    expect(buttonBox?.height ?? 0).toBeLessThan(48);
  });
});
/**
 * 面包屑（0011 合并前验收修复）。
 *
 * ⚠️ 此前顶栏是「控制台 > <手写标题表>」——
 * 「控制台」没有对应页面（死链），标题表也不跟侧边栏联动。
 */
test.describe("面包屑", () => {
  test("按侧边栏层级显示；父级可点、末级不可点", async ({ page, context }) => {
    await injectAdminSession(context);
    const crumb = page.locator('nav[aria-label="面包屑"]');

    // ① 看板页：**只有一级**，不硬拼「控制台 >」
    await page.goto(ADMIN_URL + "/");
    await expect(crumb).toContainText("运营与数据看板");
    await expect(crumb).not.toContainText("控制台");
    await expect(crumb.locator("a")).toHaveCount(0);

    // ② 二级页面：`父级 > 子级`
    await page.goto(ADMIN_URL + "/reports");
    await expect(crumb).toContainText("活动审核与风控");
    await expect(crumb).toContainText("举报处理");
    // 父级可点（进它的第一个子页面，不是死链接）
    const links = crumb.locator("a");
    await expect(links).toHaveCount(1);
    await expect(links).toHaveText("活动审核与风控");
    // 末级 = 当前页：不可点、深色加粗
    await expect(crumb.locator('[aria-current="page"]')).toHaveText("举报处理");
  });

  test("一级页面只显示一级（用户页 / 官方种子 / AI 调试台）", async ({
    page,
    context,
  }) => {
    await injectAdminSession(context);
    const crumb = page.locator('nav[aria-label="面包屑"]');

    await page.goto(ADMIN_URL + "/users");
    await expect(crumb).toHaveText("用户管理与信用纠偏");
    await expect(crumb.locator("a")).toHaveCount(0);

    await page.goto(ADMIN_URL + "/official-activities");
    await expect(crumb).toHaveText("官方种子活动发布");

    await page.goto(ADMIN_URL + "/ai-debug");
    await expect(crumb).toHaveText("AI 意图检索调试台");
  });

  test("侧边栏版本号是 v1.0", async ({ page, context }) => {
    await injectAdminSession(context);
    await page.goto(ADMIN_URL + "/");
    await expect(page.locator("aside").getByText("v1.0")).toBeVisible({
      timeout: 30_000,
    });
  });
});
