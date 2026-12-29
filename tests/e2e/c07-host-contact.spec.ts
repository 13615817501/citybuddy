import { expect, test, request as playwrightRequest } from "@playwright/test";
import type { Page } from "@playwright/test";
import { ciLogin } from "./helpers";

/**
 * C07 团长联系方式的可见性（2026-12-21 修）。
 *
 * ## 修的是什么
 *
 * 团长联系方式**只对已报名者可见**（`GET /activities/:id/host-contact`，
 * 未报名返回 403 `ACTIVITY_NOT_ENROLLED`）。C 端详情页此前有两个缺陷：
 *
 * 1. **联系方式区块被写在「报名成功弹层」里** ⇒ 弹层一关，联系方式连同
 *    「无法联系团长」的说明**双双消失** —— 页面看起来像「从没报名过」；
 * 2. **`onLoad` 不取联系方式** ⇒ 报名之后从广场再进详情页，联系方式**再也不出现**
 *    （报名关系是持久的，不是「报名那一刻的一阵子」）。
 *
 * ## 这条用例钉住的三种状态
 *
 * - **未报名者**：既看不到号码，也**看不到**「无法联系团长」的提示 ——
 *   那是已报名者才关心的事，而且它会泄露「这个活动有没有留联系方式」；
 * - **已报名者（新建活动、填了手机号）**：**关闭报名成功弹层后**仍显示号码，
 *   **离开页面再进来**仍显示号码；
 * - **已报名者（种子活动 —— 它**故意**没有联系方式）**：显示「当前无法通过平台联系团长」，
 *   **不编造**号码。
 *
 * ⚠️ **种子活动为什么没有联系方式**：见 `apps/api/prisma/seed.ts` 的注释 ——
 * 那批活动是「历史活动没有联系方式」的**活样本**，报名成功页那条兼容路径靠它们守着。
 */

const API_URL = process.env.E2E_API_URL ?? "http://localhost:3000/api/v1";

/** 种子里的「周六滨江羽毛球新手局」—— **故意**没有团长联系方式。 */
const SEED_ACTIVITY_ID = "00000000-0000-4000-8000-000000000001";

/** 测试用团长手机号（新建活动时填进去）。 */
const HOST_PHONE = "13800138777";

/**
 * uni-app H5 的全局对象（页面里 `uni.navigateTo` 就是它）。
 * ⚠️ 显式声明类型 —— 测试文件不在任何包的 typecheck 范围内，
 * 但 lint（eslint TS 规则）会看到未声明的全局。
 */
declare const uni: {
  navigateTo(options: { url: string }): void;
  navigateBack(): void;
};

/** 登录拿令牌（用开发码；同一后缀恒定映射到同一账号 ⇒ 重复跑幂等）。 */
async function loginAs(code: string): Promise<{ accessToken: string }> {
  const apiContext = await playwrightRequest.newContext();
  try {
    const res = await apiContext.post(`${API_URL}/auth/login/wechat`, {
      data: { code },
    });
    expect(res.ok()).toBeTruthy();
    const body = (await res.json()) as { accessToken: string };
    return body;
  } finally {
    await apiContext.dispose();
  }
}

/**
 * 新建一个**带团长联系方式**的活动（走真实 API）。
 *
 * ⚠️ **为什么用 API 而不是发局页 UI**：这个用例要测的是「联系方式的可见性」，
 * 发局页的表单只是搭台面 —— 用 UI 会把「表单能不能填对」也混进来，
 * 失败时说不清是哪个环节坏了。
 *
 * ⚠️ **标题别带「联系方式」这类词** —— 内容合规层会把它当**引流行为**拦掉
 * （实测 422 `MODERATION_REJECTED`：标题「报名后仍能看到联系方式」命中 traffic 规则）。
 * 那是规则在正常工作，不是 bug。
 */
async function createActivityWithPhone(title: string): Promise<string> {
  const { accessToken } = await loginAs("dev-wechat-code-c07-host");
  const apiContext = await playwrightRequest.newContext();
  try {
    const future = new Date();
    future.setDate(future.getDate() + 7);
    const res = await apiContext.post(`${API_URL}/activities`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      data: {
        title,
        description: "C07 用例的活动",
        category: "sports",
        tags: ["羽毛球"],
        city: "上海",
        // ⚠️ 0013：区域与团长联系方式**必填** —— 缺一个会被参数校验先拦掉（422）
        district: "浦东",
        address: "测试地址 100 号",
        meetingFeature: "穿红色外套",
        hostContactPhone: HOST_PHONE,
        scheduledAt: future.toISOString(),
        durationMinutes: 120,
        capacity: 8,
      },
    });
    expect(res.ok()).toBeTruthy();
    const body = (await res.json()) as { id: string };
    return body.id;
  } finally {
    await apiContext.dispose();
  }
}

/** 打开活动详情页（**整页加载**，保证是新页面实例）。 */
async function openActivity(page: Page, activityId: string): Promise<void> {
  await page.goto(`/#/pages/activity-detail/index?id=${activityId}`);
  await page.reload();
  await page.waitForTimeout(2500);
}

/** 填紧急联系人 + 勾免责协议（不点报名）。 */
async function fillEmergencyContact(page: Page): Promise<void> {
  // ⚠️ **不能用 `getByPlaceholder`** —— uni-app H5 把占位文案渲染成
  // 一个**独立的 overlay 元素**，原生 input 的 placeholder 属性是空的
  // （2026-12-21 实测：按 placeholder 定位会一直等不到）。
  //
  // ⚠️ **也不能按顺序取前两个** —— 账号上**已存**紧急联系人时，
  // 姓名框**不渲染**（设计稿 C05 只有一个电话框，姓名静默复用已存的），
  // 于是第一个 input 变成 `type=number` 的电话框（2026-12-21 实测）。
  // ⇒ 按 **input 的 type** 分派：number → 电话，其余 → 姓名。
  const inputs = page.locator(".field__inputs input");
  const count = await inputs.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    const type = await inputs.nth(i).getAttribute("type");
    if (type === "number") {
      await inputs.nth(i).fill("13800138000");
    } else {
      await inputs.nth(i).fill("测试联系人");
    }
  }
  // ⚠️ 免责协议的勾选框是**自定义 view**（不是 input[type=checkbox]）——
  // 按 checkbox 定位会等不到。
  await page.locator(".agreement").click();
}

/**
 * 报名（**必定成功**）—— 用于「每次都新建活动」的用例。
 *
 * ⚠️ **CTA 文案有多个变体**（「申请入局」「立即确认报名 (免费预约)」…），
 * **不能按文案判断要不要报名**（2026-12-21 实测：文案不匹配 ⇒ 报名步骤被跳过）。
 */
async function enrollAndExpectSuccess(page: Page): Promise<void> {
  await fillEmergencyContact(page);
  await page.locator(".actionbar__cta").click();
  await expect(page.locator(".modal")).toBeVisible({ timeout: 30_000 });
  await closeSuccessModal(page);
}

/**
 * 报名（**能报就报**）—— 用于「同一个账号可能已经报过名」的用例。
 *
 * ⚠️ **不能断言「一定会出现报名成功弹层」** —— 账号固定（开发码），
 * 重复跑时它**已经报过名** ⇒ 后端拒绝重复报名 ⇒ **没有弹层**，
 * 页面走的是「已报名」态。
 * ⇒ 弹层**软等**：出现就关掉；没出现就继续。
 * 真正要断言的是**联系方式的可见性**，不是报名这一步本身。
 */
async function enrollIfPossible(page: Page): Promise<void> {
  const cta = page.locator(".actionbar__cta");
  // ⚠️ **已报名时底栏显示的是「状态条」，`.actionbar__cta` 根本不存在**（0020 收口）——
  //    旧写法直接 `isEnabled()` 会**一直等到超时**才抛错（元素找不到）。
  // ⇒ 先问「在不在」，再问「能不能点」。
  if ((await cta.count()) === 0) return;
  if (!(await cta.isEnabled())) return;
  await fillEmergencyContact(page);
  await cta.click();
  await page
    .locator(".modal")
    .waitFor({ state: "visible", timeout: 20_000 })
    .catch(() => {
      // 已报名 / 被拒 —— 没有成功弹层，继续断言联系方式可见性
    });
  if (await page.locator(".modal").count()) await closeSuccessModal(page);
}

/** 关闭「报名成功」弹层。 */
async function closeSuccessModal(page: Page): Promise<void> {
  await page.locator(".modal__close").click();
  await expect(page.locator(".modal")).toHaveCount(0, { timeout: 15_000 });
}

/**
 * 离开详情页再回来。
 *
 * ⚠️ **必须走 `uni.navigateTo`（新的页面实例）**，不能只改 hash ——
 * uni-app H5 在「同路由不同 query」的 hash 切换下**不会重新触发 `onLoad`**，
 * 页面实例被复用、状态全是上一个活动的（2026-12-21 实测）。
 * 真实用户路径是「广场 → 点卡片」= `uni.navigateTo`，这里照着走。
 */
async function reopenActivity(page: Page, activityId: string): Promise<void> {
  await page.evaluate((id) => {
    uni.navigateBack();
    setTimeout(() => {
      uni.navigateTo({ url: `/pages/activity-detail/index?id=${id}` });
    }, 300);
  }, activityId);
  await page.waitForTimeout(2500);
}

test.describe("C07 团长联系方式可见性", () => {
  // ⚠️ **给足时间**：这条要「登录 → 进详情 → 填表报名 → 关弹层 → 离开再回来」，
  // 而 H5 是 **vite dev server**（按需编译，首次加载要现编译模块）——
  // 默认 30s 在冷启动时会超时（2026-12-21 实测）。
  test.setTimeout(120_000);

  test("未报名者：看不到号码，也看不到「无法联系团长」的提示", async ({
    page,
  }) => {
    const activityId =
      await createActivityWithPhone("e2e C07 周六羽毛球局（甲）");
    await ciLogin(page);
    await openActivity(page, activityId);

    await expect(page.locator(".contact")).toHaveCount(0);
    // ⚠️ **「无法联系团长」的提示也不该出现** ——
    // 那是已报名者才关心的事，而且它会泄露「这个活动有没有留联系方式」。
    await expect(page.locator(".notice--pending")).toHaveCount(0);
  });

  test("已报名者（新建活动）：关闭报名成功弹层后仍显示号码，离开再进来也还在", async ({
    page,
  }) => {
    const activityId =
      await createActivityWithPhone("e2e C07 周六羽毛球局（乙）");
    await ciLogin(page);
    await openActivity(page, activityId);

    // 报名前的报名成功弹层里**没有**联系方式（它住在详情页里）
    await expect(page.locator(".contact")).toHaveCount(0);

    await enrollAndExpectSuccess(page);

    // ① 关闭弹层后仍显示号码 —— **这条就是本次修的 bug**
    await expect(page.locator(".contact__phone")).toHaveText(HOST_PHONE, {
      timeout: 15_000,
    });

    // ② 离开页面再进来，**报名关系是持久的** ⇒ 号码必须还在
    await reopenActivity(page, activityId);
    await expect(page.locator(".contact__phone")).toHaveText(HOST_PHONE, {
      timeout: 15_000,
    });
  });

  test("已报名者（种子活动 · 没有联系方式）：显示「无法联系团长」且不编造号码", async ({
    page,
  }) => {
    await ciLogin(page);
    await openActivity(page, SEED_ACTIVITY_ID);

    // 报名（**可能已经报过名** —— 账号固定，重复跑时会跳过这一步）
    await enrollIfPossible(page);

    // 种子活动**故意**没有团长联系方式 ⇒ 说明「联系不上」，**不编造号码**
    await expect(page.locator(".notice--pending")).toContainText(
      "当前无法通过平台联系团长",
      { timeout: 20_000 },
    );
    await expect(page.locator(".contact")).toHaveCount(0);
  });
});
