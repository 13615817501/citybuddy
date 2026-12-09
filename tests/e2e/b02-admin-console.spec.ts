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
      "风控与争议工单",
    ]) {
      await expect(page.getByText(caption)).toBeVisible({ timeout: 30_000 });
    }

    // 卡内子项：环比 / 成局率 / 种子局 / 延迟 / 降级 / 纠偏单数
    for (const sub of [
      "环比昨日",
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
});

test.describe("活动审核与风控", () => {
  test("强制下架：原因必填，填了才生效", async ({ page, context }) => {
    await injectAdminSession(context);
    await page.goto(ADMIN_URL + "/activities?status=OPEN");
    await expect(page.getByText("活动内容风控中心")).toBeVisible({
      timeout: 30_000,
    });

    const firstOffline = page.getByRole("button", { name: "强制下架" }).first();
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
  test("按手机号搜索 → 掩码展示 → 信用纠偏（绝对值）→ 封禁", async ({
    page,
    context,
  }) => {
    // ⚠️ **测试用户在本用例里现建**（走 C 端 `login/sms`）——
    // 手机号密文用的密钥与**当前运行的 API** 一致，掩码断言才确定性成立。
    // seed 用户（小林）的密文是 `.env` 密钥加密的，而 Playwright 自起的 API
    // 可能带着另一把测试密钥 → 解不开只会显示 `****`（降级路径，单测已覆盖）。
    // 每次跑用**新手机号**：上一轮封禁的用户没有解封端点，复用会卡在「已封禁」。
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
        .getByText("已封禁")
        .first(),
    ).toBeVisible({ timeout: 30_000 });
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
