import { expect, test } from "@playwright/test";
import { ciLogin } from "./helpers";

/**
 * 种子封面的端到端验证（0014）。
 *
 * **验证的是「封面这条链路真的通了」**：
 *   ① 种子活动的详情页展示的是**真实封面**（对象存储里那张），
 *      而不是设计系统内的渐变占位图；
 *   ② 那张图**加载成功**（不是裂图）—— 即对象存储上的公开地址确实能取回图片。
 *
 * ⚠️ **为什么用详情页而不是广场列表**：
 * 广场是分页的，种子封面挂在哪几条上取决于排序 ⇒ 断言「列表里第一屏有封面」
 * 会随数据漂移。详情页按 id 直达，**确定性地**落在那条带封面的种子上。
 *
 * ⚠️ **前置条件**：跑这条用例之前必须先跑过封面装配
 * （`pnpm db:seed:covers`）—— CI 的 `e2e` job 就是这个顺序：
 * MinIO healthy → 装配脚本跑完 → 校验脚本 → e2e。
 */

/** 官方种子活动（0014 给它配了封面）。 */
const SEEDED_ACTIVITY_ID = "00000000-0000-4000-8000-000000000001";

test.setTimeout(120_000);

test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

test("种子封面：详情页展示真实封面，且图片加载成功", async ({ page }) => {
  await ciLogin(page);
  // ⚠️ **H5 是 hash 路由** —— URL 必须是 `/#/pages/...`（少了 `#/` 会落到 SPA 的
  //    兜底路由，页面根本不是详情页）。见 `tests/e2e/c07-host-contact.spec.ts` 同款写法。
  await page.goto(`/#/pages/activity-detail/index?id=${SEEDED_ACTIVITY_ID}`);
  await page.waitForTimeout(2500);

  const cover = await page.evaluate(() => {
    const host = document.querySelector(".hero__cover");
    const img = host?.querySelector("img");
    return {
      found: Boolean(host),
      src: img ? (img.getAttribute("src") ?? "") : "",
      // naturalWidth = 0 表示图片没加载出来（裂图）
      broken: img ? img.complete && img.naturalWidth === 0 : true,
      width: img ? img.naturalWidth : 0,
    };
  });

  expect(cover.found, "详情页渲染了封面区").toBe(true);
  expect(cover.src, "封面地址指向对象存储里的对象").toContain(
    "/activities/2026/01/",
  );
  expect(cover.src, "不是占位图（占位图是 activity-cover.svg）").not.toContain(
    "activity-cover",
  );
  expect(
    cover.broken,
    "封面不能是裂图（对象存储上的公开地址要能取回图片）",
  ).toBe(false);
  expect(cover.width, "封面图片真的解码出来了").toBeGreaterThan(0);
});
