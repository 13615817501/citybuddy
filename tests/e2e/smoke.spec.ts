import { expect, test } from "@playwright/test";

/**
 * 冒烟测试：验证 C 端能起来，且 API 可达。
 * 关键旅程（发布需求 → 匹配 → 派单 → 完成 → 评价）随功能实现逐步补齐。
 */

test("C 端能起来并重定向到授权页", async ({ page }) => {
  await page.goto("/");
  // ⚠️ 入口页只做重定向（`0008a-1` 起）——
  // 而且 uni-app 会**按页面改 document.title**（授权页是「授权登录」），
  // 所以不能再断言标题里有 CityBuddy。
  await page.waitForURL(/\/pages\/auth\/index/);
  await expect(page.getByText("授权登录", { exact: true })).toBeVisible();
});

test("健康检查接口返回 ok", async ({ request }) => {
  const apiUrl = test.info().project.metadata.apiUrl as string;
  const res = await request.get(`${apiUrl.replace("/api/v1", "")}/health`);

  expect(res.ok()).toBeTruthy();
  const body = (await res.json()) as { status: string };
  expect(body.status).toBe("ok");
});
