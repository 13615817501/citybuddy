import { expect, test } from '@playwright/test';

/**
 * 冒烟测试：验证 C 端首页可加载，且 API 可达。
 * 关键旅程（发布需求 → 匹配 → 派单 → 完成 → 评价）随功能实现逐步补齐。
 */

test('C 端首页可加载并展示标题', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/CityBuddy/);
});

test('健康检查接口返回 ok', async ({ request }) => {
  const apiUrl = test.info().project.metadata.apiUrl as string;
  const res = await request.get(`${apiUrl.replace('/api/v1', '')}/health`);

  expect(res.ok()).toBeTruthy();
  const body = (await res.json()) as { status: string };
  expect(body.status).toBe('ok');
});
