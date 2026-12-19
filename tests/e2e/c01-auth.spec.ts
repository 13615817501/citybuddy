import { expect, test } from "@playwright/test";

/**
 * C 端授权登录与偏好设置的端到端验证（0008a-1）。
 *
 * **验证的是「真链路」，不是渲染**：
 *   ① 区划列表真的来自 `GET /geo/districts`（页面上的项数与接口返回一致）；
 *   ② 13 个偏好标签真的走 `shared` 的映射表（提交的是**类目**，不是细分标签）；
 *   ③ 登录拿到的 JWT 真的带在请求头里（`GET /users/me` 能读回来）；
 *   ④ **回访登录命中 update 逻辑** —— 同一个开发码第二次登录，
 *      改掉的常住区与偏好在账号上真的变了（`0008a-1` 修掉的那个静默丢弃）。
 *
 * 跑法：先起 `pnpm dev:app`（H5，5173）与 `pnpm dev:api`（3000），再
 * `pnpm test:e2e`。
 */
const API_URL = "http://localhost:3000/api/v1";

/** 这个用例要走两轮登录 + 接口断言，给足时间。 */
test.setTimeout(90_000);

/** 手机视口 —— 设计稿基于 390×844。 */
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

/** 从页面里把 uni 存的令牌取出来（uni-app H5 存的是 {type,data} 包装）。 */
async function readToken(
  page: import("@playwright/test").Page,
): Promise<string | null> {
  return page.evaluate(() => {
    const raw = window.localStorage.getItem("cb_token");
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as { data?: string } | string;
      return typeof parsed === "string" ? parsed : (parsed.data ?? null);
    } catch {
      return raw;
    }
  });
}

/**
 * 登录成功后落到 **AI 找局页**（`0008a-2` 改的落点），
 * 偏好设置要从找局页顶栏的「设置」入口进。
 *
 * ⚠️ **落点改过两次**，各有各的理由：
 *   · `0008a-1` 时期登录后是直接停在偏好设置页的，
 *     `0008a-1` 的 design.md D8 早就预告过这次改动；
 *   · `0008a-2` 改成停在 **AI 找局页**；
 *   · `0008b` 改成停在 **活动广场页**（设计稿 C02 的「首页」）。
 *
 * → 偏好设置页**从找局页顶栏的「设置」入口进**（`0008a-2` 定的），
 * 所以这里先回广场 → 再底栏进找局 → 再点「设置」。
 */
async function gotoPreferences(page: import("@playwright/test").Page) {
  await page.waitForURL(/\/pages\/plaza\/index/, { timeout: 20_000 });
  await page.goto("/#/pages/discovery/index");
  await page.waitForTimeout(2000);
  await page.locator(".topbar__action").click();
  /**
   * ⚠️ **重新加载一次** ——
   * uni-app 的 H5 端会把**旧页面实例留在 DOM 里**（只是被 transform 移出屏幕，
   * Playwright 仍认为它「可见」）。
   * 于是 DOM 里会有**两个授权页实例**，各带一个 `position: fixed` 的区划弹层
   * → `locator(".sheet__chips .cb-chip").first()` 命中的是**旧实例**的那个
   * → 改区改在旧页面上，保存时写的是新区 → 断言「改区后常住区应被更新」偶发挂。
   *
   * → reload 之后 DOM 里只剩**一个**授权页实例，定位器不再有歧义。
   */
  await page.waitForTimeout(1000);
  await page.reload({ waitUntil: "load" });
  await page.waitForTimeout(1500);
  await expect(page.getByText("偏好设置", { exact: true })).toBeVisible({
    timeout: 15_000,
  });
}

test("C 端授权登录：区划分组来自接口、偏好映射走 shared、JWT 带上、回访更新生效", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  // ---- 入口重定向到授权页
  await page.goto("/");
  await page.waitForURL(/\/pages\/auth\/index/);
  await expect(page.getByText("授权登录", { exact: true })).toBeVisible();
  await page.screenshot({
    path: "backups/screenshots/c01-auth.png",
    fullPage: true,
  });

  // ---- ① 区划列表来自接口：先问接口有多少项，再数页面上有多少项
  const districts = (await (
    await page.request.get(`${API_URL}/geo/districts`)
  ).json()) as {
    code: string;
    name: string;
    cityCode?: string;
  }[];
  expect(districts.length).toBeGreaterThan(1);

  // ---- ①b 多城市（0012）：列表覆盖平台支持的**全部**城市，且能按城市取
  //
  // ⚠️ 这里打的是**真接口**（不 mock）—— 它验证的是字典本身，
  // 而字典是唯一事实源，前端不复制。所以这条断言同时守住了
  // 「前端不硬编码城市名」与「加城市不用改前端」。
  const cities = districts.filter((d) => !d.cityCode);
  expect(cities.map((c) => c.code)).toEqual(["310000", "330100"]);
  expect(districts.filter((d) => d.cityCode === "310000")).toHaveLength(16);
  expect(districts.filter((d) => d.cityCode === "330100")).toHaveLength(13);

  // 按城市取：只给该城市及其区域（`cityCode` 是 0012 新增的可选参数）
  const hzOnly = (await (
    await page.request.get(`${API_URL}/geo/districts?cityCode=330100`)
  ).json()) as typeof districts;
  expect(hzOnly).toHaveLength(14); // 杭州 + 13 区
  expect(
    hzOnly.every((d) => d.code === "330100" || d.cityCode === "330100"),
  ).toBe(true);

  // 不传参数 = 返回全部（**与加 cityCode 参数之前逐字节相同**）
  expect(districts).toHaveLength(hzOnly.length + 17); // 14 + 上海 17

  // 平台不支持的城市 → 空数组（不是 404：那是一个空结果，不是错误）
  const unknown = (await (
    await page.request.get(`${API_URL}/geo/districts?cityCode=999999`)
  ).json()) as typeof districts;
  expect(unknown).toEqual([]);

  // ---- ② 偏好：勾一个类目标签 + 一个非类别标签（**未登录态只有偏好区**）
  await page
    .locator(".cb-chip:visible", { hasText: "羽毛球搭子" })
    .first()
    .click();
  await page
    .locator(".cb-chip:visible", { hasText: "新手包容/友好" })
    .first()
    .click();
  await expect(page.getByText("已选 2 项")).toBeVisible();

  // ---- ③ 授权登录（登录后落到 AI 找局页，再从「设置」进偏好设置）
  await page.locator(".cta:visible").click();
  await gotoPreferences(page);

  // ---- ④ 区划选择（**已登录态才有「常住区域」**）
  await page.locator(".picker__field:visible").click();
  await expect(page.getByText("选择常住区域")).toBeVisible();
  await expect(page.locator(".sheet__chips .cb-chip:visible")).toHaveCount(
    districts.filter((d) => d.cityCode).length,
  );
  await page.screenshot({ path: "backups/screenshots/c01-districts.png" });

  // 选一个区（取接口返回的第一个区，不是写死的）
  const firstDistrict = districts.find((d) => d.cityCode)!;
  await page
    .locator(".sheet__chips .cb-chip:visible", { hasText: firstDistrict.name })
    .first()
    .click();
  await expect(page.locator(".picker__value")).toContainText(
    firstDistrict.name,
  );
  // 选了区要保存才落库
  await page.locator(".cta:visible").click();
  await page.waitForTimeout(1500);

  const token = await readToken(page);
  expect(token, "登录后应当拿到令牌").toBeTruthy();

  // 令牌真的能当 Bearer 用（请求头带上了）
  const me = await page.request.get(`${API_URL}/users/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(me.ok()).toBeTruthy();
  const profile = (await me.json()) as {
    preferenceTags: string[];
    preferenceSubTags: string[];
    district: string | null;
    districtCode: string | null;
  };

  // 提交的是**类目**（sports）—— 画像维度
  expect(profile.preferenceTags).toEqual(["sports"]);
  // 非类别标签（新手包容/友好）**不进画像**
  expect(profile.preferenceTags).not.toContain("新手包容/友好");
  // ⚠️ 但**细分标签原样存着** —— 回显靠它（1:1，不摊开）
  expect(profile.preferenceSubTags.sort()).toEqual([
    "新手包容/友好",
    "羽毛球搭子",
  ]);
  // 常住区真的写进去了
  expect(profile.districtCode).toBe(firstDistrict.code);
  expect(profile.district).toBe(firstDistrict.name);

  await page.screenshot({
    path: "backups/screenshots/c01-logged-in.png",
    fullPage: true,
  });

  // ---- ④ 回访登录：同一账号（同一个开发码）再登录一次并改设置 → 命中 update 逻辑
  await page.locator(".ghost:visible").click();
  await expect(page.getByText("授权登录", { exact: true })).toBeVisible();
  // 退出后回到**未登录态**：没有常住区域可改，但偏好区可以先勾上
  await expect(page.locator(".picker__field:visible")).toHaveCount(0);

  // 勾一个别的偏好 → 这次登录走的是**回访分支**（update），
  // 旧实现里那个分支不写偏好 → 新值会被静默丢弃
  await page
    .locator(".cb-chip:visible", { hasText: "徒步骑行" })
    .first()
    .click();
  await page.locator(".cta:visible").click();
  await gotoPreferences(page);

  // 再改常住区（已登录态才有常住区域）→ 走 PUT
  const secondDistrict = districts.filter((d) => d.cityCode)[1];
  await page.locator(".picker__field:visible").click();
  await page
    .locator(".sheet__chips .cb-chip:visible", { hasText: secondDistrict.name })
    .first()
    .click();
  await page.locator(".cta:visible").click();
  await page.waitForTimeout(1500);

  const token2 = await readToken(page);
  const me2 = await page.request.get(`${API_URL}/users/me`, {
    headers: { Authorization: `Bearer ${token2}` },
  });
  const profile2 = (await me2.json()) as {
    preferenceTags: string[];
    preferenceSubTags: string[];
    districtCode: string | null;
  };

  // ⚠️ 这两条就是「回访登录静默丢弃」那个 Bug 的护栏：
  //    旧实现里 update 分支不写这些字段 → 这里会拿到旧值。
  expect(
    profile2.preferenceSubTags,
    "回访登录后偏好应被更新，而不是被丢弃",
  ).toEqual(["徒步骑行"]);
  expect(profile2.preferenceTags, "回访登录后偏好应被更新").toEqual(
    expect.arrayContaining(["outdoor", "walking"]),
  );
  expect(profile2.districtCode, "改区后常住区应被更新，而不是被丢弃").toBe(
    secondDistrict.code,
  );

  expect(errors, "页面不应有运行时错误").toEqual([]);
});

/**
 * 偏好回显**不许摊开**。
 *
 * ⚠️ 这是本模块最核心的一条护栏：
 * 契约里存过**类目**（8 个），而界面勾的是**细分标签**（13 个），
 * 且**一个类目对应多个细分标签**（`sports` → 羽毛球搭子 / 网球双打 / 夜跑小队 / 极限飞盘）。
 * 只存类目时，回显只能「按类目反推」→ 用户点了 3 个，刷新后变成 8 个。
 * → 现在账号上存**细分标签**，回显按它 1:1 还原。
 */
test("勾 3 个偏好 → 登录 → 刷新 → 仍然正好 3 个，文案一字不差", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForURL(/\/pages\/auth\/index/);
  await page.waitForTimeout(1500);

  const picks = ["羽毛球搭子", "剧本杀/重策桌游", "新手包容/友好"];
  for (const label of picks) {
    await page.locator(".cb-chip:visible", { hasText: label }).first().click();
  }
  await expect(page.getByText("已选 3 项")).toBeVisible();

  // 登录前先把「选中的文案」记下来 —— 刷新后要一字不差
  const before = (await page.locator(".cb-chip--active").allTextContents()).map(
    (t) => t.replace(/✓\s*/, "").trim(),
  );
  expect(before.sort()).toEqual([...picks].sort());

  await page.locator(".cta:visible").click();
  await gotoPreferences(page);

  // **刷新**（回到冷启动：本地没有草稿，只能靠账号上的值回显）
  await page.reload();
  await page.waitForURL(/\/pages\/auth\/index/);
  await page.waitForTimeout(2500);

  const after = (await page.locator(".cb-chip--active").allTextContents()).map(
    (t) => t.replace(/✓\s*/, "").trim(),
  );
  expect(after.length, "刷新后选中的数量必须与保存前一致").toBe(3);
  expect(after.sort(), "刷新后选中的文案必须与保存前一致").toEqual(
    [...before].sort(),
  );

  // 服务端也存的是细分标签（不是类目）
  const token = await readToken(page);
  const me = (await (
    await page.request.get(`${API_URL}/users/me`, {
      headers: { Authorization: `Bearer ${token}` },
    })
  ).json()) as { preferenceSubTags: string[]; preferenceTags: string[] };
  expect(me.preferenceSubTags.sort()).toEqual([...picks].sort());
  // 类目仍然只有 2 个（羽毛球搭子→sports、剧本杀→boardgame；新手包容是非类别）
  expect(me.preferenceTags.sort()).toEqual(["boardgame", "sports"]);
});

/**
 * 未登录与已登录的界面**必须严格分开**。
 *
 * 未登录：标题「授权登录」、偏好勾选、授权按钮、**协议勾选框**、合规卡片。
 * 已登录：偏好回显、**常住区域**、「保存偏好与常住区」、「退出登录」，
 * **协议勾选框与授权按钮都不许出现**（登录后还让用户「同意协议」是残留 Bug）。
 */
test("未登录有协议勾选、没有常住区；登录后协议消失、常住区出现", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForURL(/\/pages\/auth\/index/);
  await page.waitForTimeout(1500);

  // ---- 未登录
  await expect(page.getByText("授权登录", { exact: true })).toBeVisible();
  await expect(page.locator(".agreement")).toBeVisible();
  await expect(page.locator(".trust"), "未登录时合规卡片要在").toBeVisible();
  await expect(page.getByText("微信一键授权登录")).toBeVisible();
  // 未登录不该出现「保存」「退出登录」「常住区域」
  await expect(page.getByText("保存偏好与常住区")).toHaveCount(0);
  await expect(page.getByText("退出登录")).toHaveCount(0);
  await expect(page.locator(".picker__field:visible")).toHaveCount(0);

  // ---- 登录后
  await page.locator(".cta:visible").click();
  /**
   * ⚠️ **显式进偏好设置页**，不要靠「登录后授权页还留在 DOM 里」——
   * 登录后落点是**活动广场页**（`redirectTo` 把授权页换掉了），
   * 授权页的 DOM 会被清掉。
   * 以前落点是找局页（要等 AI，几秒），授权页的 DOM 还在 DOM 里等着被测到 ——
   * 那是**靠巧合过的**，广场页加载快（只有一个请求）就露馅了。
   */
  await page.waitForURL(/\/pages\/plaza\/index/, { timeout: 20_000 });
  await gotoPreferences(page);
  await expect(page.getByText("偏好设置", { exact: true })).toBeVisible({
    timeout: 15_000,
  });

  await expect(
    page.locator(".agreement"),
    "协议勾选框必须从 DOM 里消失",
  ).toHaveCount(0);
  await expect(page.locator(".trust"), "合规卡片必须从 DOM 里消失").toHaveCount(
    0,
  );
  await expect(page.getByText("微信一键授权登录")).toHaveCount(0);
  await expect(
    page.locator(".picker__field:visible"),
    "常住区域必须出现",
  ).toBeVisible();
  await expect(page.getByText("保存偏好与常住区")).toBeVisible();
  await expect(page.getByText("退出登录")).toBeVisible();

  // 退出登录是**纯文本按钮**：无边框、无背景、居中、#999
  const ghost = page.locator(".ghost:visible");
  await expect(ghost).toBeVisible();
  /**
   * ⚠️ **等页面进场动画结束再读样式** ——
   * uni-app 的页面切换有转场动画，动画期间元素还没进渲染树，
   * `getComputedStyle` 会返回**空串**（不是 `rgba(0,0,0,0)`）→ 断言偶发挂。
   */
  await page.waitForTimeout(400);
  const ghostStyle = await ghost.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      background: style.backgroundColor,
      border: style.borderTopWidth,
      justify: style.justifyContent,
      color: getComputedStyle(el.querySelector(".ghost__text")!).color,
      fontSize: getComputedStyle(el.querySelector(".ghost__text")!).fontSize,
    };
  });
  expect(ghostStyle.background, "退出按钮不能有背景").toBe("rgba(0, 0, 0, 0)");
  expect(ghostStyle.border, "退出按钮不能有边框").toBe("0px");
  expect(ghostStyle.justify, "退出按钮要水平居中").toBe("center");
  expect(ghostStyle.color, "退出按钮文字颜色").toBe("rgb(153, 153, 153)");
  // 字号用 27rpx（= 设计稿的 14px；rpx 换算到 390 视口是 14.04px）
  expect(parseFloat(ghostStyle.fontSize), "退出按钮字号 14px").toBeCloseTo(
    14,
    1,
  );
});

/**
 * 标签的**布局不许抖**。
 *
 * ⚠️ 标签区是 flex-wrap 排的 —— 只要选中的那个标签宽度变了一像素，
 * **后面的标签就会整排位移**。原来的「✓」图标就是元凶（它让内容宽度变了）。
 */
test("选中标签前后尺寸完全一致（连续点击不位移）", async ({ page }) => {
  await page.goto("/");
  await page.waitForURL(/\/pages\/auth\/index/);
  await page.waitForTimeout(1500);

  const chip = page
    .locator(".cb-chip:visible", { hasText: "羽毛球搭子" })
    .first();
  const before = await chip.boundingBox();

  await chip.click();
  await page.waitForTimeout(400);
  const after = await chip.boundingBox();

  expect(before, "点击前要有尺寸").not.toBeNull();
  expect(after!.width, "选中后宽度不能变").toBeCloseTo(before!.width, 1);
  expect(after!.height, "选中后高度不能变").toBeCloseTo(before!.height, 1);

  // 连续点击也不能位移（选中 → 取消 → 选中）
  await chip.click();
  await page.waitForTimeout(300);
  await chip.click();
  await page.waitForTimeout(300);
  const again = await chip.boundingBox();
  expect(again!.width).toBeCloseTo(before!.width, 1);
  expect(again!.height).toBeCloseTo(before!.height, 1);

  // 选中态里**不许再有勾图标**
  const mark = await page.locator(".cb-chip--active .chip__check").count();
  expect(mark, "选中标签里不应再有 ✓ 图标").toBe(0);
});

/**
 * **不许出现横向滚动条**。
 *
 * ⚠️ 设计稿的环境光斑（ambient glow orbs）是**故意往画布外溢出**的
 * （`right: -92rpx`）—— 它不能把文档撑宽，否则整页横向滚动、右侧内容被截断。
 *
 * 回归过一次（`scrollWidth` 438 vs 视口 390）→ 用断言钉住。
 */
test("页面没有横向溢出（两种状态 + 弹层打开时）", async ({ page }) => {
  const overflow = async () =>
    page.evaluate(() => {
      const de = document.documentElement;
      return {
        scrollWidth: de.scrollWidth,
        clientWidth: de.clientWidth,
        bodyScrollWidth: document.body.scrollWidth,
      };
    });

  await page.goto("/");
  await page.waitForURL(/\/pages\/auth\/index/);
  await page.waitForTimeout(1500);

  let m = await overflow();
  expect(m.scrollWidth, "未登录态不允许横向溢出").toBeLessThanOrEqual(
    m.clientWidth,
  );
  expect(m.bodyScrollWidth).toBeLessThanOrEqual(m.clientWidth);

  // 登录后落到活动广场页（多了活动卡片与底部导航）
  await page.locator("uni-button.cta").first().click();
  await page.waitForURL(/\/pages\/plaza\/index/, { timeout: 20_000 });
  await page.waitForTimeout(800);
  m = await overflow();
  expect(m.scrollWidth, "已登录态不允许横向溢出").toBeLessThanOrEqual(
    m.clientWidth,
  );

  // 偏好设置页（多了常住区域卡片）
  await gotoPreferences(page);
  await page.waitForTimeout(800);
  m = await overflow();
  expect(m.scrollWidth, "偏好设置页不允许横向溢出").toBeLessThanOrEqual(
    m.clientWidth,
  );

  // 弹层打开时（底部弹层 + 遮罩）
  await page.locator(".picker__field:visible").click();
  await page.waitForTimeout(600);
  m = await overflow();
  expect(m.scrollWidth, "弹层打开时不允许横向溢出").toBeLessThanOrEqual(
    m.clientWidth,
  );
});

/**
 * 区划列表加载失败 → **明确说明**且**不允许提交常住区域**。
 *
 * ⚠️ 失败与空必须分开：把「拉不到」显示成「暂无可选区域」是骗用户
 * （`0008a-1` 的 D8 已经立过这条规矩）。
 * 这条是 `0008a-1` 的 qa-report 留给 `0008a-2` 的 Action Item 1。
 */
test("区划列表加载失败 → 明确说明失败，且不允许提交常住区域", async ({
  page,
}) => {
  // ① 先登录（拿到真实的登录态）——
  //    区划列表**只在已登录态拉**（未登录时那一块根本不显示，拉了也用不上）
  await page.goto("/");
  await page.waitForURL(/\/pages\/auth\/index/);
  await page.locator("uni-button.cta").first().click();
  await page.waitForURL(/\/pages\/plaza\/index/, { timeout: 20_000 });

  // ② 再让区划接口失败，进偏好设置页
  await page.route("**/geo/districts", (route) => route.abort());
  await page.goto("/#/pages/auth/index");
  await page.waitForTimeout(3000);

  // 明确说了是「加载失败」（不是「没有数据」）
  await expect(
    page.getByText("常住区域列表加载失败，请检查网络后重试"),
  ).toBeVisible();
  // **不允许提交常住区域**（选择器被禁用）
  await expect(page.locator(".picker__field--disabled")).toHaveCount(1);
});
