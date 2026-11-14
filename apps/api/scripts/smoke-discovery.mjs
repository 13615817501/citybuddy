/**
 * 冒烟脚本 + 跨边界契约测试（`pnpm --filter @citybuddy/api smoke`）。
 *
 * **为什么需要它**：两端各自的单测都绿，不代表两端**拼起来**能跑。
 * 之前就踩过两次：
 *   1. API ↔ AI 服务契约错配 —— 预算与时段被静默丢弃、理由全空，接口照样 200；
 *   2. 守卫与 JWT 策略缺失 —— 所有接口 500。
 * 两次的共同点：**没有一个测试真的打过 HTTP 边界**。
 *
 * 这个脚本打的是**真实链路**：真登录 → 真打 /discovery → 断言关键约束没丢。
 * 任何一端的契约漂移，这里都会红。
 *
 * 前置条件：API 与 AI 服务都在跑。
 *   pnpm --filter @citybuddy/api dev
 *   cd apps/ai-service && uv run uvicorn app.main:app --port 8765
 */

const BASE =
  process.env.API_BASE_URL ?? "http://localhost:3000/api/v1";
const PHONE = process.env.SMOKE_PHONE ?? "13800000000";
const CODE = process.env.SMOKE_CODE ?? "123456";

/**
 * 微信授权登录用的开发期 code。
 *
 * **服务端在非生产环境会放行「以 `WECHAT_DEV_CODE` 开头」的 code**
 * （生产环境完全忽略这个开关）。所以这里用一个带时间戳的 code：
 * 每次冒烟都是**一个全新的身份** → 每次都在测「首次建号」这条路径，
 * 而不是碰巧复用了上次的账号。
 */
const WECHAT_CODE =
  process.env.SMOKE_WECHAT_CODE ?? `dev-wechat-code-smoke-${Date.now()}`;

/** 断言失败收集器 —— 一次跑完所有检查，别一条一条试。 */
const failures = [];
function check(label, ok, detail) {
  const mark = ok ? "  ok  " : " FAIL ";
  console.log(`[${mark}] ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures.push(label);
}

async function request(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.headers ?? {}),
    },
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, body: json };
}

async function post(path, body, token) {
  return request(path, {
    method: "POST",
    body: JSON.stringify(body),
    token,
  });
}

async function get(path, token) {
  return request(path, { method: "GET", token });
}

console.log(`目标：${BASE}\n`);

// ---- 1. 登录（公开接口，验证 JWT 签发与守卫放行逻辑）
const login = await post("/auth/login/sms", { phone: PHONE, code: CODE });
check("登录返回 2xx", login.status >= 200 && login.status < 300, `status=${login.status}`);
const token = login.body?.accessToken;
check("拿到 accessToken", typeof token === "string" && token.length > 0);

if (!token) {
  console.log("\n登录失败，后面的检查无法进行。");
  process.exit(1);
}

// ---- 2. AI 找局（走三路召回 + 理由生成）
const query = "周末滨江羽毛球，50元以内，新手友好";
const disc = await post("/discovery", { query }, token);
check("/discovery 返回 2xx", disc.status >= 200 && disc.status < 300, `status=${disc.status}`);

const items = disc.body?.items ?? [];
check("召回到活动", items.length > 0, `items=${items.length}`);

// ---- 3. 契约检查：意图字段没被丢掉
// 这一条是本次修复的核心断言：AI 服务给的是 snake_case，
// API 侧曾经按 camelCase 读，预算与时段被静默丢弃。
const intent = disc.body?.intent ?? {};
check("意图带出类别", Array.isArray(intent.categories) && intent.categories.length > 0, JSON.stringify(intent.categories));
check("预算没丢（50元以内 -> 5000 分）", intent.budgetCents === 5000, `budgetCents=${intent.budgetCents}`);

// ---- 4. 理由生成：每条结果都要有可读理由
const withReason = items.filter((it) => typeof it.matchReason === "string" && it.matchReason.length > 0);
check("每条结果都有匹配理由", withReason.length === items.length, `${withReason.length}/${items.length}`);

// ---- 5. 行政区划：区域过滤没丢（编码化后的关键约束）
// 这一条是 0003 收尾（3'.1–3'.5）加的：
// 意图里的区要能转成行政区划编码，且结构过滤真的按编码收窄。
const districtQuery = "浦东的羽毛球局";
const districtRes = await post("/discovery", { query: districtQuery }, token);
check(
  "/discovery 区域查询返回 2xx",
  districtRes.status >= 200 && districtRes.status < 300,
  `status=${districtRes.status}`,
);
const districtIntent = districtRes.body?.intent ?? {};
check(
  "区域意图带出行政区划编码",
  typeof districtIntent.districtCode === "string" && districtIntent.districtCode.length === 6,
  `districtCode=${districtIntent.districtCode}`,
);
check("城市维度始终存在", typeof districtIntent.cityCode === "string", `cityCode=${districtIntent.cityCode}`);
const districtItems = districtRes.body?.items ?? [];
check(
  "结果都落在该区域内",
  districtItems.length > 0 &&
    districtItems.every((it) => it.districtCode === districtIntent.districtCode),
  `${districtItems.length} 条`,
);

// ---- 6. 降级标记存在（embedding 不可用时 dense 通道缺席是预期行为）
check("返回降级标记", typeof disc.body?.degraded === "boolean", `degraded=${disc.body?.degraded}`);

// ---- 7. 未登录应被拒（守卫真的在生效）
const anon = await post("/discovery", { query });
check("未登录被拒（401/403）", anon.status === 401 || anon.status === 403, `status=${anon.status}`);

// ---- 8. 微信授权登录（0004a）：建号 → 令牌 → 偏好与常住区域落库
//
// 这是本模块的核心链路：**一次请求同时完成建号与写入偏好/区域**。
const wechat = await post("/auth/login/wechat", {
  code: WECHAT_CODE,
  nickname: "冒烟搭子",
  preferenceTags: ["sports", "food"],
  homeCityCode: "310000",
  homeDistrictCode: "310115",
});
check(
  "微信授权登录返回 2xx",
  wechat.status >= 200 && wechat.status < 300,
  `status=${wechat.status} body=${JSON.stringify(wechat.body).slice(0, 160)}`,
);

const wechatToken = wechat.body?.accessToken;
check("微信登录拿到 accessToken", typeof wechatToken === "string" && wechatToken.length > 0);

const wechatUser = wechat.body?.user ?? {};
check(
  "建号写入了偏好标签",
  Array.isArray(wechatUser.preferenceTags) &&
    wechatUser.preferenceTags.includes("sports") &&
    wechatUser.preferenceTags.includes("food"),
  JSON.stringify(wechatUser.preferenceTags),
);
check(
  "建号写入了常住城市编码",
  wechatUser.cityCode === "310000",
  `cityCode=${wechatUser.cityCode}`,
);
check(
  "建号写入了常住区域编码",
  wechatUser.districtCode === "310115",
  `districtCode=${wechatUser.districtCode}`,
);
check(
  "常住区域的中文名由字典解析出来",
  wechatUser.district === "浦东",
  `district=${wechatUser.district}`,
);
check(
  "roles 是签发时的快照（member）",
  Array.isArray(wechatUser.roles) && wechatUser.roles.length === 1 && wechatUser.roles[0] === "member",
  JSON.stringify(wechatUser.roles),
);
check("建号时手机号不落明文", wechatUser.phone === undefined, "响应里没有手机号字段");

// ---- 9. 拿微信令牌打一个受保护端点（令牌真的能用）
const authed = await get("/activities", wechatToken);
check("带令牌的请求返回 2xx", authed.status >= 200 && authed.status < 300, `status=${authed.status}`);

// ---- 10. 未登录 401，且响应体不含资源内容
const unauthed = await get("/activities");
check("未登录访问受保护端点返回 401", unauthed.status === 401, `status=${unauthed.status}`);
check(
  "401 的响应体不含资源内容",
  !("items" in (unauthed.body ?? {})) && !("data" in (unauthed.body ?? {})),
  JSON.stringify(unauthed.body).slice(0, 120),
);

// ---- 11. 回访登录不动偏好标签与常住区域（0004a 的关键不变量）
const again = await post("/auth/login/wechat", {
  code: WECHAT_CODE,
  nickname: "冒烟搭子改了昵称",
  // 故意提交**不同**的偏好与区域 —— 回访时它们必须被忽略
  preferenceTags: ["music"],
  homeDistrictCode: "310101",
});
check("回访登录返回 2xx", again.status >= 200 && again.status < 300, `status=${again.status}`);
const againUser = again.body?.user ?? {};
check(
  "回访登录后偏好标签不变",
  JSON.stringify(againUser.preferenceTags) === JSON.stringify(wechatUser.preferenceTags),
  `${JSON.stringify(wechatUser.preferenceTags)} -> ${JSON.stringify(againUser.preferenceTags)}`,
);
check(
  "回访登录后常住区域不变",
  againUser.districtCode === wechatUser.districtCode,
  `${wechatUser.districtCode} -> ${againUser.districtCode}`,
);
check("回访登录更新了资料（昵称）", againUser.nickname === "冒烟搭子改了昵称", `nickname=${againUser.nickname}`);

console.log("");
if (failures.length > 0) {
  console.error(`冒烟失败 ${failures.length} 项：`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(
  "冒烟通过：登录 → AI 找局 → 意图 → 理由 → 鉴权 → 微信建号 → 偏好与区域落库，全链路 OK。",
);
