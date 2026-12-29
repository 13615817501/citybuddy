import { expect, test } from "@playwright/test";

/**
 * B01 运营台登录（0007）。
 *
 * 覆盖规格「B 端运营入口独立登录」与「B 端会话与访问控制」：
 * 1. 未登录访问后台 → 重定向登录页；
 * 2. 运营账号 + 正确密码 → 进入看板，侧边栏显示昵称；
 * 3. 密码错 / 账号不存在 → **同一句**「账号或密码不正确」（防枚举）；
 * 4. 登出后回登录页，再访问后台仍被拦。
 *
 * ⚠️ 演示凭证来自 seed（与 B 端设计稿 B01 一致）。
 */

const ADMIN_URL = process.env.E2E_ADMIN_URL ?? "http://localhost:3001";
const ADMIN_ACCOUNT = "haolin.lin@citybuddy.internal";
const ADMIN_PASSWORD = "CityBuddy#Enterprise";

// next dev 按需编译，首次进每个路由都要现编译
test.setTimeout(90_000);

async function fillLogin(
  page: import("@playwright/test").Page,
  account: string,
  password: string,
) {
  await page.goto(ADMIN_URL + "/login");
  // ⚠️ 用**可见 label** 而不是 `#id` 定位 —— 设计稿换版时把 id 从
  // `account`/`password` 改成了 `admin-account`/`admin-password`，
  // 按 id 写的用例整轮全挂（2026-11-24 实测 6 连败）。label 跟界面文案走，
  // 改版时至少能在「文案变了」这个语义层被发现，而不是莫名超时。
  await page.getByLabel("管理员账号").fill(account);
  await page.getByLabel("登录密码").fill(password);
  await page.click("#submit-btn");
}

test("未登录访问后台 → 重定向到登录页", async ({ page }) => {
  await page.goto(ADMIN_URL + "/");
  await page.waitForURL(/\/login/, { timeout: 30_000 });
  // 落到登录页的标志：表单标题（旧稿的「CityBuddy 管理后台」字样已不存在）
  await expect(page.getByRole("heading", { name: "管理员登录" })).toBeVisible();
});

test("运营账号登录成功 → 进入看板，侧边栏显示昵称", async ({ page }) => {
  await fillLogin(page, ADMIN_ACCOUNT, ADMIN_PASSWORD);

  // 登录成功后 replace 到 /
  // ⚠️ **60s 而不是 30s**：这一击要付「server action 模块首编 ~8s」+
  // 「看板路由首编」（globalSetup 已带会话预热，但 action 的首编只能靠真点击触发）。
  // dev 按需编译的账不该记在产品头上（实测冷缓存时 30s 刚好不够）。
  await page.waitForURL(ADMIN_URL + "/", { timeout: 60_000 });
  // 落到看板的标志：**面包屑**标题（KPI 卡文案会随设计稿改，标题不会）
  await expect(
    page.locator('nav[aria-label="面包屑"]').getByText("运营与数据看板"),
  ).toBeVisible({ timeout: 30_000 });
  // 侧边栏用户卡显示 seed 运营账号的昵称
  await expect(page.getByText("运营小助手")).toBeVisible();
});

test("密码错误 → 提示「账号或密码不正确」，停在登录页", async ({ page }) => {
  await fillLogin(page, ADMIN_ACCOUNT, "wrong-password");

  await expect(page.getByText("账号或密码不正确")).toBeVisible({
    timeout: 15_000,
  });
  await expect(page).toHaveURL(/\/login/);
});

test("账号不存在 → 与密码错误**同一句**提示（防枚举）", async ({ page }) => {
  await fillLogin(page, "nobody@citybuddy.internal", ADMIN_PASSWORD);

  await expect(page.getByText("账号或密码不正确")).toBeVisible({
    timeout: 15_000,
  });
});

/**
 * 布局规范（`harness/conventions/b-end-layout.md` §2.2）的行为断言：
 * 大屏一屏无滚动条；小屏允许唯一的全局滚动条且 CTA 始终可触达。
 *
 * ⚠️ 这两条是**规范**不是观感偏好 —— 曾经照设计稿把外层写成
 * `h-screen overflow-hidden`，小屏下登录按钮被裁掉够不着。
 */
test("1080p 大屏一屏放下，不出滚动条", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(ADMIN_URL + "/login");
  await page.waitForTimeout(2000);

  const m = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight: window.innerHeight,
  }));
  expect(m.scrollHeight).toBeLessThanOrEqual(m.innerHeight);

  // 1080p 空间充足 —— 营销区（雷达卡）应正常展示，**不被误降级**
  await expect(page.getByText("实时意图召回雷达")).toBeVisible();
});

/**
 * 规范 §2.2 流式高度锁：800px 高时卡片取 80vh=640px（落在 min/max 之间），
 * 营销区完整展示、整页一屏无滚动条（640 + chrome ≈ 788 ≤ 800）。
 * ⚠️ 回归保险：曾用 `hidden` 做「降级」→ 左半屏剩空深色板；曾用媒体查询压内部 →
 * 压扁失真。两次都被用户判「和设计稿没对齐」。
 */
test("800px 高的笔记本视口：营销区照常展示且一屏无滚动条", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(ADMIN_URL + "/login");
  await page.waitForTimeout(2000);

  await expect(page.getByText("实时意图召回雷达")).toBeVisible();
  await expect(page.getByText("混合检索", { exact: true })).toBeVisible();

  const m = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight: window.innerHeight,
  }));
  expect(m.scrollHeight).toBeLessThanOrEqual(m.innerHeight);
});

/**
 * 规范 §2.2 终极兜底：625px 高（1366×768 笔记本 100% 缩放的真实内高）放不下一张
 * **不压缩**的卡（左面板自然高约 601 + 最简 chrome 约 88）→ 允许全局滚动，
 * 但绝不裁剪、绝不压缩：营销区完整展示，底部数据卡必须完整落在卡片盒子里
 * （高度锁的 min-h 底线守着这件事）。
 */
test("625px 高：不裁剪不压缩，兜底滚动且 CTA 可触达", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 625 });
  await page.goto(ADMIN_URL + "/login");
  await page.waitForTimeout(2000);

  // 营销区一个都不许藏
  await expect(page.getByText("实时意图召回雷达")).toBeVisible();
  await expect(page.getByText("混合检索", { exact: true })).toBeVisible();

  // **不裁剪**：底部数据卡完整落在主卡片盒子里
  const clip = await page.evaluate(() => {
    const card = document.querySelector("main > div:nth-child(2)")!;
    const label = [...card.querySelectorAll("span")].find((s) =>
      s.textContent?.includes("混合检索"),
    )!;
    const cb = card.getBoundingClientRect();
    const sb = label.closest("div")!.getBoundingClientRect();
    return { cardBottom: cb.bottom, statsBottom: sb.bottom };
  });
  expect(clip.statsBottom).toBeLessThanOrEqual(clip.cardBottom + 1);

  // 兜底滚动：滚到底 CTA 可触达
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(
    page.getByRole("button", { name: "登录进入控制台" }),
  ).toBeVisible();
});

test("极矮视口（560px 高）自然滚动，滚到底登录按钮仍可触达", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 560 });
  await page.goto(ADMIN_URL + "/login");
  await page.waitForTimeout(2000);

  // 就算要滚，营销区也**不藏**（§2.2：严禁 hidden，兜底滚动 ≠ 隐藏）
  await expect(page.getByText("实时意图召回雷达")).toBeVisible();

  const m = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight: window.innerHeight,
  }));
  // 内容比视口高 → 允许出现全局滚动条（防御性兜底）
  expect(m.scrollHeight).toBeGreaterThan(m.innerHeight);

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  // CTA 文案是「登录进入控制台」（新稿去掉了旧稿「登 录」中间的空格）；
  // 用子串匹配：按钮里还有 material-symbols 图标的连字文本，accessible name
  // 末尾会带上它，整串相等匹配会挂。
  await expect(
    page.getByRole("button", { name: "登录进入控制台" }),
  ).toBeVisible();
});

test("登出后回登录页，再访问后台仍被拦", async ({ page }) => {
  await fillLogin(page, ADMIN_ACCOUNT, ADMIN_PASSWORD);
  await page.waitForURL(ADMIN_URL + "/", { timeout: 30_000 });
  // 落到看板的标志：**面包屑**标题（KPI 卡文案会随设计稿改，标题不会）
  await expect(
    page.locator('nav[aria-label="面包屑"]').getByText("运营与数据看板"),
  ).toBeVisible({ timeout: 30_000 });

  // 侧边栏底部的登出按钮
  await page.click('button[title="退出登录"]');
  await page.waitForURL(/\/login/, { timeout: 30_000 });

  // 会话已清 —— 再进后台又被拦回登录页
  await page.goto(ADMIN_URL + "/users");
  await page.waitForURL(/\/login/, { timeout: 30_000 });
});

/**
 * 登录页的**自定义表单校验**（`b-end-form-validation.md`）。
 *
 * ⚠️ 此前用浏览器原生 `required` → 弹出灰色的「请填写此字段」气泡，
 * 与全站规范割裂。现在改成自校验（红字 + 红框 + 聚焦）。
 */
test.describe("登录页表单校验", () => {
  test("空提交被拦下：红字 + 红框 + 聚焦第一个错误字段，且无原生气泡", async ({
    page,
  }) => {
    await page.goto(ADMIN_URL + "/login");
    await expect(page.getByRole("heading", { name: "管理员登录" })).toBeVisible(
      { timeout: 30_000 },
    );

    // 原生校验气泡会打这条 console 错误
    let nativeBubble = false;
    page.on("console", (m) => {
      if (/An invalid form control|not focusable/i.test(m.text())) {
        nativeBubble = true;
      }
    });

    await page.click("#submit-btn");
    await page.waitForTimeout(500);

    // 账号红字（挂在该字段下）
    await expect(
      page.locator('[data-field="account"] [role="alert"]'),
    ).toHaveText("请填写管理员账号");
    await expect(
      page.locator('[data-field="password"] [role="alert"]'),
    ).toHaveText("请填写登录密码");

    // 聚焦落在第一个错误字段
    const focused = await page.evaluate(() => document.activeElement?.id);
    expect(focused).toBe("admin-account");

    // 输入框变红
    const border = await page
      .locator("#admin-account")
      .evaluate((el) => getComputedStyle(el.parentElement).borderColor);
    expect(border).toBe("rgb(244, 63, 94)");

    // 红字**绝对定位**（不占文档流 → 不把登录按钮挤出屏幕）
    const position = await page
      .locator('[data-field="account"]')
      .evaluate((el) => getComputedStyle(el).position);
    expect(position).toBe("absolute");

    // 没有浏览器原生气泡
    expect(nativeBubble).toBe(false);
  });

  test("格式错在失焦时报错；改成合法值后红字立刻消失", async ({ page }) => {
    await page.goto(ADMIN_URL + "/login");
    await expect(page.getByRole("heading", { name: "管理员登录" })).toBeVisible(
      { timeout: 30_000 },
    );

    await page.fill("#admin-account", "abc");
    await page.locator("#admin-password").click();
    await expect(
      page.locator('[data-field="account"] [role="alert"]'),
    ).toHaveText("请输入手机号或正确的邮箱");

    // 修复反馈：改成合法值，红字立刻消失
    await page.fill("#admin-account", "haolin.lin@citybuddy.internal");
    await expect(
      page.locator('[data-field="account"] [role="alert"]'),
    ).toHaveCount(0);
  });
});
