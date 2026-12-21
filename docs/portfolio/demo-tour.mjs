#!/usr/bin/env node
/**
 * 作品集演示脚本 —— 驱动**真实运行的应用**，逐屏截图。
 *
 * ## 为什么是脚本而不是手工截图
 *
 * 手工截图会**过期**：应用一改，截图与实际不符，
 * 而读者无法分辨「这是旧版」还是「坏了」。
 * 脚本产出的截图**每次跑都对应当天的真实界面**，
 * 且「demo 可跑」这句话本身也由脚本兑现（跑一遍就知道能不能跑）。
 *
 * ## 前置条件（缺一不可，脚本会自己检查并给出提示）
 *
 * 1. **四个服务都起着**：
 *    - C 端 H5 `http://localhost:5173`
 *    - B 端运营台 `http://localhost:3001`
 *    - 业务后端 `http://localhost:3000`
 *    - AI 服务 `http://localhost:8765`
 *    起法见 [`docs/runbooks/local-dev.md`](../runbooks/local-dev.md)；
 * 2. **库里有种子数据**（`pnpm db:seed`）—— 空库的话页面全是空态，截图没有信息量；
 * 3. **AI 服务已预热**：第一次意图提取要等模型冷启动，容易撞上 5s 超时走降级。
 *    预热方式见本文件末尾的「预热」一节。
 *
 * ## 用法
 *
 * ```bash
 * node docs/portfolio/demo-tour.mjs
 * ```
 *
 * 产物落在 [`docs/portfolio/screenshots/`](screenshots/)（**已跟踪**，README 直接嵌图）。
 *
 * ## 幂等性
 *
 * - 登录用**固定的开发码**（`dev-wechat-code-demo-tour`）⇒ 每次跑都是同一个账号；
 * - 截图**覆盖写**同名文件；
 * - B 端那一步「信用纠偏」会**真的改一条信用分记录**（可追溯，不是假数据）——
 *   重复跑会再调一次，数字会继续往上走。这是**有意为之**：
 *   截图里的「纠偏记录」必须是系统真写出来的。
 *
 * ## 诚实约定
 *
 * - 脚本**不 mock 任何接口** —— 截图里的一切都来自真实链路；
 * - 某个环节真的降级了（AI 不可用、守卫挡掉了理由），
 *   脚本**照实拍**，并在 [`README.md`](README.md) 里标明该屏走的是哪条路径 ——
 *   **不假装成完整能力**；
 * - 脚本**找不到预期元素就退出非 0**，不会拍一张空页面糊弄过去。
 */
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, "screenshots");

const APP_URL = process.env.DEMO_APP_URL ?? "http://localhost:5173";
const ADMIN_URL = process.env.DEMO_ADMIN_URL ?? "http://localhost:3001";
const API_URL = process.env.DEMO_API_URL ?? "http://localhost:3000/api/v1";
const AI_URL = process.env.DEMO_AI_URL ?? "http://localhost:8765";

/** 演示账号 —— 与 seed 的输出一致（也是 B 端设计稿 B01 上那套）。 */
const ADMIN_ACCOUNT = "haolin.lin@citybuddy.internal";
const ADMIN_PASSWORD = "CityBuddy#Enterprise";

/** C 端开发码 —— 固定后缀 ⇒ 每次跑都是同一个账号（幂等的前提）。 */
const C_DEV_CODE = "dev-wechat-code-demo-tour";

/** 找局屏用的自然语言 query —— 与评测集 q01 同款，便于对照。 */
const QUERY = "周末滨江羽毛球，50元以内，新手友好";

const problems = [];

/**
 * 检查前置条件 —— 不满足就**提前**说清楚，而不是让脚本跑到一半失败。
 *
 * ⚠️ 判据是「**能连上**」，不是「返回 200」：
 * B 端根路径未登录时会 307 跳登录页、`/health` 之外的服务也可能给别的状态码 ——
 * 那都说明**服务起着**。用 `res.ok` 判会把「服务正常」误报成「服务不可达」。
 */
async function checkPrerequisites() {
  const checks = [
    ["C 端 H5", APP_URL],
    ["B 端运营台", ADMIN_URL],
    ["业务后端", `${API_URL.replace(/\/api\/v1$/, "")}/health`],
    ["AI 服务", `${AI_URL}/health`],
  ];
  for (const [name, url] of checks) {
    try {
      // ⚠️ 20s：`next dev` 是**按需编译**，冷启动首次请求要现编译 3–10s，
      // 5s 的探活会把「正在编译」误判成「服务挂了」。
      await fetch(url, { signal: AbortSignal.timeout(20_000) });
    } catch (e) {
      problems.push(`${name} 不可达：${url} —— ${e.message}`);
    }
  }
  if (problems.length > 0) {
    console.error("✗ 前置条件不满足：\n");
    for (const p of problems) console.error(`  · ${p}\n`);
    console.error("起服务见 docs/runbooks/local-dev.md。\n");
    process.exit(1);
  }
}

/** 截图 + 落盘 + 打印（脚本的产物就是截图，命名即索引）。 */
async function shot(page, name, note) {
  const file = join(OUT_DIR, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  console.log(`  📸 ${name}.png —— ${note}`);
}

/** 等一个元素出现；等不到就记进 problems（最后统一失败，不静默糊过去）。 */
async function expectVisible(page, locator, what, timeout = 30_000) {
  try {
    await locator.first().waitFor({ state: "visible", timeout });
  } catch {
    problems.push(`等不到「${what}」（等待 ${timeout}ms）`);
    return false;
  }
  return true;
}

// --------------------------------------------------------------- C 端

async function runCTour(browser) {
  console.log("\n▸ C 端（390×844）");
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    locale: "zh-CN",
  });
  const page = await context.newPage();

  // ① 登录（走真实界面：微信一键授权 → 开发码）
  await page.goto(APP_URL, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1500);
  const onAuth = page.url().includes("/pages/auth/index");
  if (onAuth) {
    await page.locator("uni-button.cta").first().click();
    await page.waitForURL(/\/pages\/plaza\/index/, { timeout: 30_000 });
  }
  await expectVisible(page, page.getByText("探索同城局"), "广场页标题");
  await page.waitForTimeout(1200);
  await shot(page, "01-c-plaza", "C 端 · 广场（登录后的落地页）");

  // ② AI 找局：输入自然语言 → 点「全城寻局」→ 看带理由的结果
  await page.goto(`${APP_URL}/#/pages/discovery/index`);
  await page.waitForTimeout(2500);
  await expectVisible(page, page.getByText("AI 智能寻局"), "找局页标题");
  // ⚠️ 输入框是 **uni-app 的 `<uni-textarea>`**（里面才是原生 textarea）——
  // 按 `input` 定位会等不到（2026-12-21 实测）。
  const composer = page.locator("textarea");
  await composer.first().fill(QUERY);
  // ⚠️ 点的是 **`uni-button` 本身**，不是里面的 `<span>` ——
  // 点 span 会被外层按钮拦截（"intercepts pointer events"），实测必超时。
  await page
    .locator("uni-button")
    .filter({ hasText: "全城寻局" })
    .first()
    .click();
  // ⚠️ AI 意图提取要等模型 —— 给足时间，别把「等模型」当成「页面坏了」
  await page.waitForTimeout(12000);
  await page.waitForLoadState("networkidle").catch(() => {});
  await shot(page, "02-c-discovery", `C 端 · AI 找局（query：${QUERY}）`);

  // ③ 个人中心（信用分、偏好、常住区）
  await page.goto(`${APP_URL}/#/pages/profile/index`);
  await page.waitForTimeout(2500);
  await page.waitForLoadState("networkidle").catch(() => {});
  await shot(page, "03-c-profile", "C 端 · 个人中心（信用分与资料）");

  // ④ 375px 窄屏 —— ⚠️ **复用同一个 context**（只改视口），
  // 新开 context 会没有 localStorage 里的登录态 ⇒ 落在授权登录页（拍了个寂寞）。
  console.log("\n▸ C 端窄屏（375×812）");
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`${APP_URL}/#/pages/plaza/index`);
  await page.waitForTimeout(3500);
  await page.waitForLoadState("networkidle").catch(() => {});
  await shot(page, "04-c-plaza-375", "C 端 · 广场（375px 窄屏）");

  await context.close();
}

// --------------------------------------------------------------- B 端

async function runBTour(browser) {
  console.log("\n▸ B 端（1440×900）");
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    locale: "zh-CN",
  });
  const page = await context.newPage();

  // ① 登录（真实界面）
  await page.goto(`${ADMIN_URL}/login`, { waitUntil: "load" });
  // ⚠️ **必须等 React 水合完成再操作** —— 水合没完成时表单上还没挂
  // `onSubmit`，点「登录」会走**原生表单提交**（GET /login?），
  // 页面原样弹回登录页，看起来像「密码错了」（2026-12-21 实测）。
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(3000);
  await page.getByLabel("管理员账号").fill(ADMIN_ACCOUNT);
  await page.getByLabel("登录密码").fill(ADMIN_PASSWORD);
  await page.click("#submit-btn");
  await page.waitForURL(`${ADMIN_URL}/`, { timeout: 60_000 });
  await page.waitForTimeout(3000);
  await expectVisible(
    page,
    page.locator('nav[aria-label="面包屑"]').getByText("运营与数据看板"),
    "看板面包屑",
  );
  await shot(
    page,
    "05-b-dashboard",
    "B 端 · 运营与数据看板（趋势 / 品类 / 统计卡）",
  );

  // ② AI 调试台：真跑一次混合检索
  await page.goto(`${ADMIN_URL}/ai-debug`, { waitUntil: "load" });
  // ⚠️ 等水合完成再操作（见上面登录那一步的注释）
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(3000);
  await expectVisible(
    page,
    page.getByText("AI 意图检索调试台").first(),
    "调试台标题",
  );
  await page.getByLabel(/用户自然语言 Query/).fill(QUERY);
  await page.getByRole("button", { name: "执行混合检索调试" }).click();
  // 试跑要等模型：意图 + 向量 + 三路召回 + 理由
  await page.waitForTimeout(20_000);
  await expectVisible(
    page,
    page.getByRole("heading", { name: "意图提取", exact: true }),
    "调试台「意图提取」区块",
    40_000,
  );
  await shot(
    page,
    "06-b-ai-debug",
    "B 端 · AI 意图检索调试台（本次试跑：意图提取 + 原始 JSON）",
  );

  // ② 再拍一张「三路召回 + RRF 分解」—— 那是这个台子**最该被看见**的部分
  // （每一路召回了什么、融合分怎么来的），首屏那张只到意图提取。
  const rrfHeading = page.getByRole("heading", {
    name: "RRF 融合排名",
    exact: true,
  });
  await rrfHeading.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1200);
  await shot(
    page,
    "07-b-ai-debug-rrf",
    "B 端 · 调试台：三路召回明细与 RRF 融合排名",
  );

  // ③ 用户管理 → 信用纠偏 → 详情抽屉（纠偏记录是**真写出来的**）
  await page.goto(`${ADMIN_URL}/users`, { waitUntil: "load" });
  // ⚠️ 等水合完成再操作（见上面登录那一步的注释）
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(3500);
  const row = page.locator("tbody tr").first();
  if (await row.isVisible().catch(() => false)) {
    const scoreCell = row.locator("td").nth(2);
    const before = Number((await scoreCell.innerText()).trim()) || 60;
    const target = before === 66 ? 67 : 66;
    await row.getByRole("button", { name: "信用纠偏" }).click();
    const dialog = page.getByRole("dialog");
    await expectVisible(page, dialog, "信用纠偏弹窗");
    await dialog.getByLabel("调整后的信用分").fill(String(target));
    await dialog.getByLabel("调整原因").fill("作品集演示：核实后上调");
    await dialog.getByRole("button", { name: "确认调整" }).click();
    await page.waitForTimeout(2500);
    await row.getByRole("button", { name: "详情" }).click();
    const drawer = page.getByRole("dialog");
    await expectVisible(page, drawer, "用户详情抽屉");
    await page.waitForTimeout(1500);
    await shot(
      page,
      "08-b-user-detail",
      "B 端 · 用户详情抽屉（刚写入的信用纠偏记录）",
    );
  } else {
    problems.push("用户管理页没有数据行（库里可能没有用户）");
  }

  // ④ 活动审核（活动内容风控中心）
  await page.goto(`${ADMIN_URL}/activities`, { waitUntil: "load" });
  // ⚠️ 等水合完成再操作（见上面登录那一步的注释）
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(3500);
  await expectVisible(
    page,
    page.getByText("活动内容风控中心").first(),
    "活动风控中心标题",
  );
  await shot(page, "09-b-activities", "B 端 · 活动内容风控中心（活动审核）");

  await context.close();
}

// --------------------------------------------------------------- 主流程

await checkPrerequisites();
mkdirSync(OUT_DIR, { recursive: true });
console.log(`截图输出目录：${OUT_DIR}`);

const browser = await chromium.launch();
try {
  // ⚠️ **B 端先拍、C 端后拍** —— 顺序是有讲究的：
  // 看板那张「AI 检索召回与降级」卡统计的是**今天**的匹配日志。
  // 若先跑 C 端找局（每次匹配都会写一条日志），看板就会显示
  // 「匹配成功率 0% / 静默降级 100% · 异常」——
  // 那是**当前 prompt 与守卫的真实水位**（见 ADR 0003），但它描述的是
  // 「这一次演示刚跑过」，不是「这个系统长这样」。
  // 先拍 B 端 ⇒ 看板呈现的是「今日尚无匹配记录」的干净状态，
  // **真实水位在演示手册里用文字说清楚**（不靠截图暗示，也不靠截图撒谎）。
  await runBTour(browser);
  await runCTour(browser);
} finally {
  await browser.close();
}

if (problems.length > 0) {
  console.error("\n✗ 演示脚本跑完了，但有几处不符合预期：\n");
  for (const p of problems) console.error(`  · ${p}\n`);
  process.exit(1);
}

console.log("\n✓ 演示脚本跑完，截图见 docs/portfolio/screenshots/");
