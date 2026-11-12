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

/** 断言失败收集器 —— 一次跑完所有检查，别一条一条试。 */
const failures = [];
function check(label, ok, detail) {
  const mark = ok ? "  ok  " : " FAIL ";
  console.log(`[${mark}] ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures.push(label);
}

async function post(path, body, token) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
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

console.log("");
if (failures.length > 0) {
  console.error(`冒烟失败 ${failures.length} 项：`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log("冒烟通过：登录 → AI 找局 → 意图 → 理由 → 鉴权，全链路 OK。");
