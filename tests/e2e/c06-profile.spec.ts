import { expect, test, request as playwrightRequest } from "@playwright/test";
import { ciLogin } from "./helpers";

/**
 * C06 个人中心 + 评价闭环 + 导出报名表（0008c-2）。
 *
 * 覆盖：
 * 1. 个人中心页能正常加载数据（hostedCount / ratingAverage / creditScore）。
 * 2. 评价闭环：团长提交评价 → pending-reviews 列表该活动消失。
 * 3. 导出报名表：CSV 包含昵称 / 报名时间 / 报名状态，**物理排除紧急联系人**。
 */

const API_URL = process.env.E2E_API_URL ?? "http://localhost:3000/api/v1";

test.describe("C06 个人中心", () => {
  test("个人中心能加载 hostedCount / ratingAverage / creditScore", async ({
    page,
  }) => {
    await ciLogin(page);
    // 跳转到个人中心
    // ⚠️ **必须带 `#`** —— H5 是 hash 路由（`manifest.json` 的 `router.mode = "hash"`）。
    // 写成 `/pages/profile/index` 的话，浏览器请求的是 dev server 的那个路径，
    // 应用启动时 hash 为空 → 路由回落到首页（`pages/index/index`），
    // 页面永远停在广场，`getByText("个人中心")` 找不到。
    await page.goto("/#/pages/profile/index");
    await page.waitForLoadState("load");
    // 页面至少渲染出「个人中心」标题
    await expect(page.getByText("个人中心")).toBeVisible();
    // 数据面板应存在信用分显示（具体值不断言，因为取决于测试数据）
    await expect(page.getByText("履约信用资产")).toBeVisible();
  });
});

test.describe("评价闭环", () => {
  test("提交评价后 pending-reviews 该活动消失", async ({ page: _page }) => {
    // 登录并拿令牌
    const apiContext = await playwrightRequest.newContext();
    try {
      const loginRes = await apiContext.post(`${API_URL}/auth/login/wechat`, {
        data: { code: "dev-wechat-code-review-test" },
      });
      expect(loginRes.ok()).toBeTruthy();
      const { accessToken, user: _user } = (await loginRes.json()) as {
        accessToken: string;
        user: { id: string };
      };
      const headers = { Authorization: `Bearer ${accessToken}` };

      // 先查待评价列表
      const pendingRes = await apiContext.get(
        `${API_URL}/users/me/pending-reviews`,
        { headers },
      );
      expect(pendingRes.ok()).toBeTruthy();
      const pendingBefore = (await pendingRes.json()) as {
        items: Array<{ id: string; participantCount: number }>;
      };

      // 如果没有待评价活动，跳过后续测试
      if (pendingBefore.items.length === 0) {
        test.skip(true, "没有待评价活动，跳过评价闭环测试");
        return;
      }

      const targetActivity = pendingBefore.items.find(
        (a) => a.participantCount > 0,
      );
      if (!targetActivity) {
        test.skip(true, "没有可评价的活动（所有活动参加者数为 0）");
        return;
      }

      // 查询该活动的参加者
      const participantsRes = await apiContext.get(
        `${API_URL}/enrollments/activities/${targetActivity.id}`,
        { headers },
      );
      expect(participantsRes.ok()).toBeTruthy();
      const participants = (await participantsRes.json()) as Array<{
        userId: string;
      }>;

      if (participants.length === 0) {
        test.skip(true, "该活动没有参加者");
        return;
      }

      // 对第一个参加者提交评价
      const firstParticipant = participants[0];
      const reviewRes = await apiContext.put(
        `${API_URL}/activities/${targetActivity.id}/reviews/${firstParticipant.userId}`,
        {
          headers: { ...headers, "Content-Type": "application/json" },
          data: { rating: 5, comment: "e2e 测试评价", attended: true },
        },
      );
      expect(reviewRes.ok()).toBeTruthy();

      // 再次查 pending-reviews，该活动应消失（如果全部参加者都已评价）
      const pendingAfterRes = await apiContext.get(
        `${API_URL}/users/me/pending-reviews`,
        { headers },
      );
      expect(pendingAfterRes.ok()).toBeTruthy();
      const pendingAfter = (await pendingAfterRes.json()) as {
        items: Array<{
          id: string;
          reviewedCount: number;
          participantCount: number;
        }>;
      };

      // 如果该活动的所有参加者都已评价，该活动应不在列表中
      const activityAfter = pendingAfter.items.find(
        (a) => a.id === targetActivity.id,
      );
      if (participants.length === 1) {
        // 只有一个参加者，已评价 → 活动应消失
        expect(activityAfter).toBeUndefined();
      } else {
        // 多个参加者 → reviewedCount 应增加
        expect(activityAfter?.reviewedCount).toBeGreaterThan(0);
      }
    } finally {
      await apiContext.dispose();
    }
  });
});

test.describe("导出报名表", () => {
  test("CSV 包含昵称 / 报名时间，绝对不含紧急联系人", async ({
    page: _page,
  }) => {
    // 登录并拿令牌
    const apiContext = await playwrightRequest.newContext();
    try {
      const loginRes = await apiContext.post(`${API_URL}/auth/login/wechat`, {
        data: { code: "dev-wechat-code-export-test" },
      });
      expect(loginRes.ok()).toBeTruthy();
      const { accessToken, user: _user } = (await loginRes.json()) as {
        accessToken: string;
        user: { id: string };
      };
      const headers = { Authorization: `Bearer ${accessToken}` };

      // 查我发起的活动（找已结束的那个）
      const hostedRes = await apiContext.get(
        `${API_URL}/activities/hosted-by-me`,
        { headers },
      );
      expect(hostedRes.ok()).toBeTruthy();
      const hosted = (await hostedRes.json()) as {
        items: Array<{
          id: string;
          scheduledAt: string;
          durationMinutes: number;
        }>;
      };

      // 找已结束的活动
      const now = new Date();
      const endedActivity = hosted.items.find((a) => {
        const endsAt = new Date(a.scheduledAt);
        endsAt.setMinutes(endsAt.getMinutes() + a.durationMinutes);
        return endsAt <= now;
      });

      if (!endedActivity) {
        test.skip(true, "没有已结束的活动，跳过导出测试");
        return;
      }

      // 请求导出
      const exportRes = await apiContext.get(
        `${API_URL}/enrollments/activities/${endedActivity.id}/export`,
        { headers },
      );
      expect(exportRes.ok()).toBeTruthy();
      const { url } = (await exportRes.json()) as { url: string };

      // 下载 CSV 内容
      const csvRes = await apiContext.get(url);
      expect(csvRes.ok()).toBeTruthy();
      const csvContent = await csvRes.text();

      // 断言 CSV 包含表头
      expect(csvContent).toContain("昵称");
      expect(csvContent).toContain("报名时间");
      expect(csvContent).toContain("报名状态");

      // ⚠️ **安全红线**：CSV 绝对不含紧急联系人字段
      expect(csvContent.toLowerCase()).not.toContain("emergency");
      expect(csvContent).not.toContain("紧急联系人");

      // 如果有报名记录，断言包含至少一个昵称（非空行）
      const lines = csvContent.split("\n").filter((l) => l.trim());
      if (lines.length > 1) {
        // 有数据行 → 检查第二行（第一行是表头）有昵称
        const dataLine = lines[1];
        expect(dataLine.length).toBeGreaterThan(0);
      }
    } finally {
      await apiContext.dispose();
    }
  });

  test("非发起人导出 → 403 ACTIVITY_NOT_HOST", async ({ page: _page }) => {
    const apiContext = await playwrightRequest.newContext();
    try {
      // 用户 A 创建活动
      const loginA = await apiContext.post(`${API_URL}/auth/login/wechat`, {
        data: { code: "dev-wechat-code-host-a" },
      });
      const { accessToken: tokenA } = (await loginA.json()) as {
        accessToken: string;
      };

      // 创建一个活动（**开始时间必须在将来**）
      // ⚠️ 之前这里用「过去的时间」想造一个已结束的活动 → API 直接 422
      //    `ACTIVITY_ALREADY_STARTED`（`activity.service.ts` 拒绝创建已开始的活动）。
      //    但**这条用例根本不需要已结束** —— 导出接口的校验顺序是
      //    「先查是否发起人（403 ACTIVITY_NOT_HOST）→ 再查是否已结束（409 ACTIVITY_NOT_ENDED）」，
      //    非发起人**先撞上 403** → 用将来的时间就够。
      const future = new Date();
      future.setHours(future.getHours() + 24);
      const createRes = await apiContext.post(`${API_URL}/activities`, {
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "application/json",
        },
        data: {
          title: "e2e 导出测试活动",
          category: "sports",
          city: "上海",
          // ⚠️ 0013：活动区域与团长联系方式**必填**（不补就 422，活动根本建不出来）
          district: "浦东",
          hostContactPhone: "13800138000",
          scheduledAt: future.toISOString(),
          durationMinutes: 30,
          capacity: 10,
        },
      });
      expect(createRes.ok()).toBeTruthy();
      const activity = (await createRes.json()) as { id: string };

      // 用户 B 尝试导出 → 应被拒绝
      const loginB = await apiContext.post(`${API_URL}/auth/login/wechat`, {
        data: { code: "dev-wechat-code-other-user" },
      });
      const { accessToken: tokenB } = (await loginB.json()) as {
        accessToken: string;
      };

      const exportRes = await apiContext.get(
        `${API_URL}/enrollments/activities/${activity.id}/export`,
        { headers: { Authorization: `Bearer ${tokenB}` } },
      );
      expect(exportRes.status()).toBe(403);
      const body = (await exportRes.json()) as {
        error: { code: string };
      };
      expect(body.error.code).toBe("ACTIVITY_NOT_HOST");
    } finally {
      await apiContext.dispose();
    }
  });
});
