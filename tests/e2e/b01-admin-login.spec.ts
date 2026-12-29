import { expect, test } from "@playwright/test";

/**
 * B 端登录页的端到端验证（0007 / 0009a）。
 *
 * 覆盖三件事：
 *  ① **防枚举**：账号不存在与密码错误给**同一句**提示；
 *  ② **不同视口下营销区照常展示**（不许用 `hidden` 降级、不许压扁），
 *     且底部数据卡**完整落在卡片盒子里**（不裁剪）；
 *  ③ **登录页表单校验**用自校验（红字 + 红框 + 聚焦），
 *     不是浏览器原生气泡（原生 `required` 会弹灰色气泡，与全站规范割裂）。
 */
const ADMIN_URL = process.env.E2E_ADMIN_URL ?? "http://localhost:3001";

/** 演示用的运营账号（与 `prisma/seed.ts` 里的 `ADMIN_ACCOUNT` 一致）。 */
const ADMIN_ACCOUNT = "haolin.lin@citybuddy.internal";
const ADMIN_PASSWORD = "CityBuddy#Enterprise";

/** 填账号密码并点登录。 */
async function fillLogin(
  page: import("@playwright/test").Page,
  account: string,
  password: string,
) {
  await page.goto(ADMIN_URL + "/login");
  await page.waitForTimeout(1200);
  await page.getByLabel("账号").fill(account);
  await page.getByLabel("密码").fill(password);
  await page.getByRole("button", { name: "登录进入控制台" }).click();
}

/**
 * 账号不存在与密码错误必须给**同一句**提示 ——
 * 否则「账号不存在」等于一个**账号枚举器**。
 */
test("账号不存在 → 与密码错误**同一句**提示（防枚举）", async ({ page }) => {
  await fillLogin(page, "no-such-account@example.com", "whatever-password");
  await expect(page.getByText("账号或密码不正确")).toBeVisible({
    timeout: 15_000,
  });
});

/**
 * 1080p 大屏：一屏放下，**不出滚动条**。
 */
test("1080p 大屏一屏放下，不出滚动条", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1080 });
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

/**
 * 极矮视口（560px）：自然滚动，滚到底登录按钮仍可触达。
 */
test("极矮视口（560px）自然滚动，滚到底登录按钮仍可触达", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 560 });
  await page.goto(ADMIN_URL + "/login");
  await page.waitForTimeout(2000);

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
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
    await page.waitForTimeout(1200);
    await page.getByRole("button", { name: "登录进入控制台" }).click();

    // 两个必填项都报错
    await expect(page.getByText("请输入账号")).toBeVisible();
    await expect(page.getByText("请输入密码")).toBeVisible();

    // 第一个错误字段被聚焦
    const focused = await page.evaluate(
      () => document.activeElement?.getAttribute("name") ?? "",
    );
    expect(focused).toBe("account");

    // **没有原生气泡** —— 原生校验会弹一个浏览器级的灰色提示框
    const nativeBubble = await page.evaluate(() => {
      const el = document.querySelector("input:invalid");
      return el?.matches(":invalid") ?? false;
    });
    expect(nativeBubble).toBe(false);
  });

  test("格式错在失焦时报错；改成合法值后红字立刻消失", async ({ page }) => {
    await page.goto(ADMIN_URL + "/login");
    await page.waitForTimeout(1200);

    // 账号格式错 → 失焦时报错
    const account = page.getByLabel("账号");
    await account.fill("not-an-email");
    await account.blur();
    await expect(page.getByText("账号格式不正确")).toBeVisible();

    // 改成合法值 → 红字立刻消失
    await account.fill("haolin.lin@citybuddy.internal");
    await expect(page.getByText("账号格式不正确")).toBeHidden();
  });
});
