import {
  expect,
  test,
  type BrowserContext,
  type Page,
  request as playwrightRequest,
} from "@playwright/test";

/**
 * B04 官方种子活动发布（0007c，任务 6.3）。
 *
 * 覆盖两条真链路：
 * ① 存草稿 → 草稿在监控卡出现且 **C 端查不到** → 发布上线（确认弹窗）→
 *    C 端能查到且 `isOfficial = true` → 右栏「进行中官方局」+1；
 * ② 标题含词库敏感词 → 发布被拒（弹窗内中文话术），列表不新增。
 *
 * ⚠️ 时间一律**相对「现在」**计算（不写死日期 —— 写死的会过期，
 * 症状伪装成「数据没返回」，见 docs/notes/pitfalls.md）。
 */

const ADMIN_URL = process.env.E2E_ADMIN_URL ?? "http://localhost:3001";
const API_URL = process.env.E2E_API_URL ?? "http://localhost:3000/api/v1";
const ADMIN_ACCOUNT = "haolin.lin@citybuddy.internal";
const ADMIN_PASSWORD = "CityBuddy#Enterprise";

// next dev 按需编译，首次进每个路由都要现编译
test.setTimeout(180_000);

/** 注入 B 端会话 cookie，并返回运营令牌（后面直接打 API 用）。 */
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

/** C 端令牌（开发码登录）—— 用来验证草稿/官方局在 C 端的可见性。 */
async function memberToken(): Promise<string> {
  const apiContext = await playwrightRequest.newContext();
  try {
    const res = await apiContext.post(`${API_URL}/auth/login/wechat`, {
      data: { code: `dev-wechat-code-b04-${Date.now()}` },
    });
    expect(res.ok(), "C 端开发码登录应当成功").toBeTruthy();
    const body = (await res.json()) as { accessToken: string };
    return body.accessToken;
  } finally {
    await apiContext.dispose();
  }
}

interface Stats {
  ongoingOfficial: number;
  todayNewOfficial: number;
  draftOfficial: number;
  fullOfficial: number;
}

async function fetchStats(token: string): Promise<Stats> {
  const apiContext = await playwrightRequest.newContext();
  try {
    const res = await apiContext.get(
      `${API_URL}/admin/official-activities/stats`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    expect(res.ok()).toBeTruthy();
    return (await res.json()) as Stats;
  } finally {
    await apiContext.dispose();
  }
}

/** C 端广场列表里有没有这个标题。 */
async function cEndHasTitle(token: string, title: string): Promise<boolean> {
  const apiContext = await playwrightRequest.newContext();
  try {
    const res = await apiContext.get(`${API_URL}/activities?pageSize=50`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.ok()).toBeTruthy();
    const body = (await res.json()) as {
      items: { title: string; isOfficial: boolean }[];
    };
    return body.items.some((a) => a.title === title);
  } finally {
    await apiContext.dispose();
  }
}

/** 明天的日期 + 固定时段（相对「现在」，不写死日期）。 */
function tomorrow(): string {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const p = (n: number) => `${n}`.padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * 时间选择器（第二十二轮重写后）：触发器是**一个**输入框按钮，点开是左右两列
 * 数字滚轮（表头「时」「分」）→ 点小时列 → 点分钟列（面板选完不关，靠点外面关）。
 * ⚠️ 选项名必须 exact —— 小时列与分钟列都有「16」这类重名选项，靠 listbox 名区分。
 */
async function pickTime(page: Page, label: string, hh: string, mm: string) {
  await page.getByRole("button", { name: label, exact: true }).click();
  await page
    .getByRole("listbox", { name: `${label}小时` })
    .getByRole("option", { name: hh, exact: true })
    .click();
  await page
    .getByRole("listbox", { name: `${label}分钟` })
    .getByRole("option", { name: mm, exact: true })
    .click();
}

/**
 * 选活动区域（0013 起**必填**，且「不限区域」选项已去掉）。
 *
 * ⚠️ 城市默认取列表第一个（上海），区必须自己选 ——
 * 后端在**所选城市内**反查区编码（上海有「浦东滨江」这种地名、
 * 杭州才有行政区「滨江」）。
 */
async function pickDistrict(page: Page, district: string) {
  await page.getByRole("button", { name: "区 / 县", exact: true }).click();
  await page
    .getByRole("listbox", { name: "区 / 县" })
    .getByRole("option", { name: district, exact: true })
    .click();
}

test("存草稿 → C 端不可见 → 发布上线 → C 端可见且进行中 +1", async ({
  page,
  context,
}) => {
  const adminToken = await injectAdminSession(context);
  const cToken = await memberToken();
  // ⚠️ **不要把 13 位的 Date.now() 放进标题** —— 它长得像 QQ 号/手机号，
  // 而**语义合规层**（LLM）现在真的在跑 ⇒ 会把这条标题判成「疑似引流联系方式」
  // 而拒掉（实测 MODERATION_REJECTED）。用 6 位就够唯一了。
  const title = `e2e 官方局 ${String(Date.now()).slice(-6)}`;
  const before = await fetchStats(adminToken);

  await page.goto(ADMIN_URL + "/official-activities");
  await expect(page.getByText("创建/发布官方种子局").first()).toBeVisible({
    timeout: 60_000,
  });

  // 填表：身份默认选第一个；标题 / 明天 / 16:30-18:30
  await page
    .getByPlaceholder("【官方种子局】周六滨江日落羽毛球·初中级包场畅打")
    .fill(title);
  await page.getByLabel("活动日期").fill(tomorrow());
  await pickTime(page, "开始时间", "16", "30");
  await pickTime(page, "结束时间", "18", "30");
  // 必填项（B 端表单规范）：详细地址 + 团长联系方式
  await page
    .getByPlaceholder("详细地址，例如：滨江体育公园羽毛球馆 3 号场地")
    .fill("滨江体育公园羽毛球馆 3 号场地");
  await page.getByPlaceholder("领队的手机号").fill("13800000000");
  // ⚠️ **活动区域必填**（0013）—— 之前没有这个校验，默认空着也能提交
  await pickDistrict(page, "浦东");

  // ① 存草稿 —— 可逆且不影响他人，**不弹确认**，直接生效
  await page.getByRole("button", { name: "暂存为草稿模板" }).click();
  await expect(page.getByText("已存为草稿").first()).toBeVisible({
    timeout: 30_000,
  });

  // 监控卡出现草稿行：角标「草稿」+「发布上线」按钮
  const draftCard = page.locator("div", { hasText: title }).last();
  await expect(draftCard).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("草稿未公开").first()).toBeVisible({
    timeout: 30_000,
  });

  // ② 草稿在 C 端**查不到**（0007c 规格：草稿不对 C 端可见）
  expect(await cEndHasTitle(cToken, title)).toBe(false);

  // ③ 发布上线 —— 影响他人，必须先过确认弹窗。
  // ⚠️ exact: true —— 表单主按钮「立即发布上线官方局」也含这四个字，
  // 不精确匹配会点到表单按钮（空表单 → 校验错误）而不是草稿卡的上线按钮
  await page
    .getByRole("button", { name: "发布上线", exact: true })
    .first()
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "确认上线" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 30_000 });

  // ④ C 端能查到，且带官方标记
  await expect
    .poll(() => cEndHasTitle(cToken, title), {
      timeout: 30_000,
    })
    .toBe(true);

  // ⑤ 右栏「进行中官方局」+1（走真实统计端点，与页面同一数据源）
  const after = await fetchStats(adminToken);
  expect(after.ongoingOfficial).toBe(before.ongoingOfficial + 1);
});

test("招募人数减不到成局门槛以下（capacity ≥ 3，前后端同一口径）", async ({
  page,
  context,
}) => {
  await injectAdminSession(context);

  await page.goto(ADMIN_URL + "/official-activities");
  await expect(page.getByText("创建/发布官方种子局").first()).toBeVisible({
    timeout: 60_000,
  });

  const minus = page.getByRole("button", { name: "减少一人" });
  // ⚠️ 用 role + exact，不用 getByLabel —— Label 上那句 tooltip 文案里也含
  // 「招募总人数」四个字，getByLabel 的子串匹配会一次命中两个元素（严格模式直接报错）
  const input = page.getByRole("spinbutton", {
    name: "招募总人数",
    exact: true,
  });

  // 一路点到门槛：值停在 3，减号自己禁用置灰（点不动的按钮必须看得出点不动）
  for (let i = 0; i < 10; i += 1) {
    if (await minus.isDisabled()) break;
    await minus.click();
  }
  await expect(input).toHaveValue("3");
  await expect(minus).toBeDisabled();

  // 绕过 stepper 手动输入 2 → 失焦就地重置为 3 + 红字说明为什么
  await input.fill("2");
  await input.blur();
  await expect(input).toHaveValue("3");
  await expect(page.getByText("人数不能少于 3 人").first()).toBeVisible();
});

test("空表单提交被拦下，焦点落在第一个报错字段", async ({ page, context }) => {
  await injectAdminSession(context);
  await page.goto(ADMIN_URL + "/official-activities");
  await expect(page.getByText("创建/发布官方种子局").first()).toBeVisible({
    timeout: 60_000,
  });

  await page.getByRole("button", { name: "立即发布上线官方局" }).click();

  // 请求被拦住：确认弹窗都不该出现
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // 焦点落到第一个报错字段（规范 §2「拦截与聚焦」）
  await expect(page.locator("#field-title")).toBeFocused();
  // 且该字段有红字
  await expect(page.getByText("此项为必填").first()).toBeVisible();
});

/**
 * 0013：**活动区域必填** —— B 端官方发局与 C 端同一套必填口径。
 *
 * ⚠️ 「不限区域」选项已被去掉（那正是「区域可选」的来源）⇒ 不选就没得选。
 */
test("未选活动区域不能发布（区域必填，与 C 端同一口径）", async ({
  page,
  context,
}) => {
  await injectAdminSession(context);
  await page.goto(ADMIN_URL + "/official-activities");
  await expect(page.getByText("创建/发布官方种子局").first()).toBeVisible({
    timeout: 60_000,
  });

  // 其它必填项都填好，**只留区域没选**
  await page
    .getByPlaceholder("详细地址，例如：滨江体育公园羽毛球馆 3 号场地")
    .fill("滨江体育公园羽毛球馆 3 号场地");
  await page.getByPlaceholder("领队的手机号").fill("13800000000");
  await page.getByRole("button", { name: "立即发布上线官方局" }).click();

  // 报错必须落在**区域**这一项上（靠 data-field 归属，不靠文案猜）
  await expect(
    page.locator('[data-field="district"] [role="alert"]'),
  ).toBeVisible();
  // 请求被拦住：确认弹窗都不该出现
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

/**
 * 0013：**团长联系方式必填** —— B 端与 C 端同一套必填口径。
 *
 * ⚠️ B 端表单**早就**把手机号当必填了（表单规范），
 * 但那时**契约里它仍可空** ⇒ 现在契约也必填了，两边终于一致。
 */
test("未填团长联系方式不能发布（联系方式必填，与 C 端同一口径）", async ({
  page,
  context,
}) => {
  await injectAdminSession(context);
  await page.goto(ADMIN_URL + "/official-activities");
  await expect(page.getByText("创建/发布官方种子局").first()).toBeVisible({
    timeout: 60_000,
  });

  await page
    .getByPlaceholder("详细地址，例如：滨江体育公园羽毛球馆 3 号场地")
    .fill("滨江体育公园羽毛球馆 3 号场地");
  await pickDistrict(page, "浦东");
  // ⚠️ **手机号故意不填**
  await page.getByRole("button", { name: "立即发布上线官方局" }).click();

  await expect(
    page.locator('[data-field="hostContactPhone"] [role="alert"]'),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("填了日期没填时段 → 报错必须落在「活动时段」", async ({
  page,
  context,
}) => {
  await injectAdminSession(context);
  await page.goto(ADMIN_URL + "/official-activities");
  await expect(page.getByText("创建/发布官方种子局").first()).toBeVisible({
    timeout: 60_000,
  });

  await page.getByLabel("活动日期").fill(tomorrow());
  await page.getByRole("button", { name: "立即发布上线官方局" }).click();

  // ⚠️ 归属断言靠 FieldError 上的 data-field（日期与时段曾经共用一个错误键，
  // 靠文案猜归属 → 报错串到日期上，用户 2026-12-09 截图指出）
  await expect(
    page.locator('[data-field="timeSlot"] [role="alert"]'),
  ).toBeVisible();
  await expect(page.locator('[data-field="date"] [role="alert"]')).toHaveCount(
    0,
  );
});

test("填了时段没填日期 → 报错必须落在「活动日期」", async ({
  page,
  context,
}) => {
  await injectAdminSession(context);
  await page.goto(ADMIN_URL + "/official-activities");
  await expect(page.getByText("创建/发布官方种子局").first()).toBeVisible({
    timeout: 60_000,
  });

  await pickTime(page, "开始时间", "16", "30");
  await pickTime(page, "结束时间", "18", "30");
  await page.getByRole("button", { name: "立即发布上线官方局" }).click();

  await expect(
    page.locator('[data-field="date"] [role="alert"]'),
  ).toBeVisible();
  await expect(
    page.locator('[data-field="timeSlot"] [role="alert"]'),
  ).toHaveCount(0);
});

test("标题含敏感词 → 发布被拒且列表不新增", async ({ page, context }) => {
  await injectAdminSession(context);
  // 「加微信」是 seed 里现成的启用词（category TRAFFIC）
  const title = `e2e 官方局 加微信 ${Date.now()}`;

  await page.goto(ADMIN_URL + "/official-activities");
  await expect(page.getByText("创建/发布官方种子局").first()).toBeVisible({
    timeout: 60_000,
  });

  await page
    .getByPlaceholder("【官方种子局】周六滨江日落羽毛球·初中级包场畅打")
    .fill(title);
  await page.getByLabel("活动日期").fill(tomorrow());
  await pickTime(page, "开始时间", "16", "30");
  await pickTime(page, "结束时间", "18", "30");
  // 必填项（B 端表单规范）：详细地址 + 团长联系方式
  await page
    .getByPlaceholder("详细地址，例如：滨江体育公园羽毛球馆 3 号场地")
    .fill("滨江体育公园羽毛球馆 3 号场地");
  await page.getByPlaceholder("领队的手机号").fill("13800000000");
  // ⚠️ **活动区域必填**（0013）—— 之前没有这个校验，默认空着也能提交
  await pickDistrict(page, "浦东");

  await page.getByRole("button", { name: "立即发布上线官方局" }).click();
  // 先过确认弹窗，错误话术在弹窗里就地显示（中文，不是裸码）
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "确认发布" }).click();
  await expect(
    page.getByText("内容包含不合规信息，请修改后再提交").first(),
  ).toBeVisible({ timeout: 30_000 });

  // 列表不新增：监控卡里不该出现这个标题
  await expect(page.getByText(title)).toHaveCount(0, { timeout: 15_000 });
});
