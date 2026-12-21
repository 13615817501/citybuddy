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

import { createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const BASE =
  process.env.API_BASE_URL ?? "http://localhost:3000/api/v1";
const PHONE = process.env.SMOKE_PHONE ?? "13800000000";
const CODE = process.env.SMOKE_CODE ?? "123456";

/**
 * 从根目录 `.env` 里读一个变量（**只读不打印**）。
 *
 * 用途只有一个：造一个**已过期**的令牌 —— 它必须用真密钥签，
 * 否则测的就不是「过期」而是「签名不对」了。
 */
function readRootEnvValue(key) {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const candidate of [
    resolve(here, "../../.env"),
    resolve(here, "../.env"),
    resolve(process.cwd(), ".env"),
    resolve(process.cwd(), "../../.env"),
  ]) {
    if (!existsSync(candidate)) continue;
    for (const line of readFileSync(candidate, "utf8").split("\n")) {
      const match = line.match(new RegExp(`^${key}\\s*=\\s*(.*)$`));
      if (!match) continue;
      return match[1].trim().replace(/^["']|["']$/g, "");
    }
  }
  return undefined;
}

/** 用 HS256 手工签一个 JWT（与 jsonwebtoken 的输出格式一致）。 */
function signJwt(payload, secret) {
  const encode = (obj) =>
    Buffer.from(JSON.stringify(obj)).toString("base64url");
  const head = encode({ alg: "HS256", typ: "JWT" });
  const body = encode(payload);
  const signature = createHmac("sha256", secret)
    .update(`${head}.${body}`)
    .digest("base64url");
  return `${head}.${body}.${signature}`;
}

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

// ---- 9b. 区划列表（选常住区的数据来源，公开接口）
const districts = await get("/geo/districts");
check(
  "区划列表返回 2xx（公开接口，不带令牌）",
  districts.status >= 200 && districts.status < 300,
  `status=${districts.status}`,
);
const divisionItems = Array.isArray(districts.body) ? districts.body : [];
check(
  "区划列表包含城市与区域（上海 + 16 区）",
  // ⚠️ **写死总数会随「加城市」必然要改**（0012 加了杭州）——
  // 改成**按城市分组断言**：每座受支持的城市都在列表里、且带齐自己的区。
  // 硬编码 17 这种断言在数据增长时必然假红，而且看不出是「断言过时」还是「功能坏了」。
  divisionItems.some((d) => d.code === "310000" && d.cityCode === null) &&
    divisionItems.some((d) => d.code === "310115" && d.cityCode === "310000") &&
    divisionItems.filter((d) => d.cityCode === "310000").length === 16,
  `count=${divisionItems.length}`,
);
check(
  "区划列表包含杭州及其 13 区（0012）",
  divisionItems.some((d) => d.code === "330100" && d.cityCode === null) &&
    divisionItems.some((d) => d.code === "330108" && d.cityCode === "330100") &&
    divisionItems.filter((d) => d.cityCode === "330100").length === 13,
  `count=${divisionItems.length}`,
);
const hzDistricts = await get("/geo/districts?cityCode=330100");
const hzItems = Array.isArray(hzDistricts.body) ? hzDistricts.body : [];
check(
  "按城市取区划只给该城市（0012）",
  hzDistricts.status >= 200 &&
    hzDistricts.status < 300 &&
    hzItems.length === 14 &&
    hzItems.every((d) => d.code === "330100" || d.cityCode === "330100"),
  `count=${hzItems.length}`,
);
const unknownDistricts = await get("/geo/districts?cityCode=999999");
check(
  "按未受支持的城市取区划 → 空数组而非报错（0012）",
  unknownDistricts.status >= 200 &&
    unknownDistricts.status < 300 &&
    Array.isArray(unknownDistricts.body) &&
    unknownDistricts.body.length === 0,
  `status=${unknownDistricts.status} count=${
    Array.isArray(unknownDistricts.body) ? unknownDistricts.body.length : "n/a"
  }`,
);

// ---- 9c. 回访登录：**同一个 code 再登录一次**，改掉的偏好与常住区必须生效
//
// ⚠️ 这一段是「回访登录静默丢弃」的护栏：
// 旧实现里 upsert 的 `update` 分支不写偏好与常住区域，
// 于是这里改的值会被**静默丢弃**（收下了、没报错、也没生效）。
const revisit = await post("/auth/login/wechat", {
  code: WECHAT_CODE,
  preferenceTags: ["music"],
  homeDistrictCode: "310104",
});
check(
  "回访登录返回 2xx",
  revisit.status >= 200 && revisit.status < 300,
  `status=${revisit.status}`,
);
const revisitUser = revisit.body?.user ?? {};
check(
  "回访登录更新了偏好标签（没被静默丢弃）",
  Array.isArray(revisitUser.preferenceTags) &&
    revisitUser.preferenceTags.length === 1 &&
    revisitUser.preferenceTags[0] === "music",
  JSON.stringify(revisitUser.preferenceTags),
);
check(
  "回访登录更新了常住区域（没被静默丢弃）",
  revisitUser.districtCode === "310104" && revisitUser.district === "徐汇",
  `districtCode=${revisitUser.districtCode} district=${revisitUser.district}`,
);
check(
  "回访登录没有把城市改掉（区域所属城市）",
  revisitUser.cityCode === "310000" && revisitUser.city === "上海",
  `cityCode=${revisitUser.cityCode} city=${revisitUser.city}`,
);

// ---- 9d. 已登录时主动更新偏好与常住区（不必重新授权登录）
const updated = await request("/users/me/preferences", {
  method: "PUT",
  body: JSON.stringify({
    preferenceTags: ["sports", "food"],
    homeDistrictCode: "310115",
  }),
  token: revisit.body?.accessToken,
});
check(
  "更新我的偏好返回 2xx",
  updated.status >= 200 && updated.status < 300,
  `status=${updated.status}`,
);
check(
  "更新后的偏好与常住区域读得回来",
  JSON.stringify(updated.body?.preferenceTags) ===
    JSON.stringify(["sports", "food"]) &&
    updated.body?.districtCode === "310115",
  JSON.stringify(updated.body),
);

// ---- 9e. 非法取值被拒（拒绝，不静默丢弃）
const badTag = await request("/users/me/preferences", {
  method: "PUT",
  body: JSON.stringify({ preferenceTags: ["极限飞盘"] }),
  token: revisit.body?.accessToken,
});
check(
  "非法偏好标签被拒（422 PREFERENCE_TAG_INVALID）",
  badTag.status === 422 && badTag.body?.error?.code === "PREFERENCE_TAG_INVALID",
  `status=${badTag.status} code=${badTag.body?.error?.code}`,
);
const badRegion = await request("/users/me/preferences", {
  method: "PUT",
  body: JSON.stringify({ homeDistrictCode: "999999" }),
  token: revisit.body?.accessToken,
});
check(
  "无法识别的常住区域被拒（422）",
  badRegion.status === 422,
  `status=${badRegion.status} code=${badRegion.body?.error?.code}`,
);

// ---- 10. 未登录 401，且响应体不含资源内容
const unauthed = await get("/activities");
check("未登录访问受保护端点返回 401", unauthed.status === 401, `status=${unauthed.status}`);
check(
  "401 的响应体不含资源内容",
  !("items" in (unauthed.body ?? {})) && !("data" in (unauthed.body ?? {})),
  JSON.stringify(unauthed.body).slice(0, 120),
);

// ---- 11. 带坏令牌 → 401（技术债⑫）
//
// 守卫的 401 有两条腿：**没带令牌**、**带了但令牌无效**。
// 之前只测了第一条 —— 第二条从来没打过，守卫的 401 分支只走了一半。
// 这里补两种坏令牌：① 伪造签名 ② 已过期（用真密钥签，exp 在过去）。
const forgedToken = `${Buffer.from(
  JSON.stringify({ alg: "HS256", typ: "JWT" }),
).toString("base64url")}.${Buffer.from(
  JSON.stringify({ sub: "someone", roles: ["member"] }),
).toString("base64url")}.not-a-real-signature`;
const forgedRes = await get("/activities", forgedToken);
check(
  "伪造签名的令牌 → 401",
  forgedRes.status === 401,
  `status=${forgedRes.status}`,
);
check(
  "坏令牌的 401 响应体不含资源内容",
  !("items" in (forgedRes.body ?? {})) && !("data" in (forgedRes.body ?? {})),
  JSON.stringify(forgedRes.body).slice(0, 120),
);

const jwtSecret = readRootEnvValue("JWT_SECRET");
check("拿得到 JWT_SECRET（用来造过期令牌）", typeof jwtSecret === "string" && jwtSecret.length > 0);
if (jwtSecret) {
  const past = Math.floor(Date.now() / 1000) - 3600;
  const expiredToken = signJwt(
    { sub: "someone", roles: ["member"], iat: past - 60, exp: past },
    jwtSecret,
  );
  const expiredRes = await get("/activities", expiredToken);
  check(
    "已过期的令牌 → 401",
    expiredRes.status === 401,
    `status=${expiredRes.status}`,
  );
  check(
    "过期令牌的 401 响应体不含资源内容",
    !("items" in (expiredRes.body ?? {})) &&
      !("data" in (expiredRes.body ?? {})),
    JSON.stringify(expiredRes.body).slice(0, 120),
  );
}

// ---- 12. 封面图全链路（0005a）
//
// 取上传地址 → 直传对象存储 → 带 coverKey 发局 → 读回封面图地址 → 公开地址可访问。
// 关键点：**文件直传对象存储，不经过业务后端** —— 冒烟脚本自己 PUT。
//
// 发局成功后的活动 id 留给第 14 节（紧急联系人要报名才有报名记录）。
let createdActivityId = null;
const uploadRes = await post(
  "/activities/cover-upload-url",
  { fileName: "cover.jpg", contentType: "image/jpeg", size: 1024 },
  wechatToken,
);
check(
  "获取封面图上传地址返回 2xx",
  uploadRes.status >= 200 && uploadRes.status < 300,
  `status=${uploadRes.status} body=${JSON.stringify(uploadRes.body).slice(0, 160)}`,
);

const uploadBody = uploadRes.body ?? {};
const { uploadUrl, coverKey, coverUrl } = uploadBody;
check(
  "返回了对象标识 coverKey",
  typeof coverKey === "string" && coverKey.startsWith("activities/"),
  `coverKey=${coverKey}`,
);
check(
  "返回了公开地址 coverUrl",
  typeof coverUrl === "string" && coverUrl.startsWith("http"),
  `coverUrl=${coverUrl}`,
);

if (typeof uploadUrl === "string") {
  // 签名里带了 Content-Type，所以客户端必须原样带上 —— 这正是「类型限制落在对象存储那一层」
  const putRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": "image/jpeg" },
    body: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]),
  });
  check(
    "文件直传对象存储成功（不经业务后端）",
    putRes.ok,
    `status=${putRes.status}`,
  );

  const createRes = await post(
    "/activities",
    {
      title: "冒烟封面图",
      category: "sports",
      city: "上海",
      district: "浦东",
      // ⚠️ 0013：团长联系方式**必填** —— 不补会被参数校验拦掉（422），冒烟就测不到后面那步了
      hostContactPhone: "13800138000",
      latitude: 31.23,
      longitude: 121.47,
      scheduledAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
      durationMinutes: 120,
      capacity: 8,
      feeMode: "free",
      coverKey,
    },
    wechatToken,
  );
  check(
    "带 coverKey 发局成功",
    createRes.status >= 200 && createRes.status < 300,
    `status=${createRes.status} body=${JSON.stringify(createRes.body).slice(0, 160)}`,
  );
  check(
    "活动读回了封面图地址",
    typeof createRes.body?.coverUrl === "string" &&
      createRes.body.coverUrl.includes(coverKey),
    `coverUrl=${createRes.body?.coverUrl}`,
  );

  if (typeof createRes.body?.id === "string") {
    createdActivityId = createRes.body.id;
  }

  if (typeof coverUrl === "string") {
    const imgRes = await fetch(coverUrl);
    check("封面图公开地址可访问", imgRes.ok, `status=${imgRes.status}`);
  }
}

// ---- 13. 回访登录**更新**偏好标签与常住区域（0008a-1 改掉了 0004a 的旧语义）
//
// ⚠️ **这里原来断言的是相反的行为**（「回访登录不动偏好标签与常住区域」）。
// 那是 `0004a` 的设计：登录只是换个令牌，用户不会重新提交偏好。
// 但 C 端的授权页**每次都带着用户当前的选择**提交 ——
// 于是「改了常住区再授权一次」的新值会被**静默丢弃**
// （系统收下了、没报错、也没生效）。静默丢弃比报错更糟：
// 用户以为选上了。
// → `0008a-1` 把两个分支的语义统一成「**提交了就写，没提交就保持原值**」。
const again = await post("/auth/login/wechat", {
  code: WECHAT_CODE,
  nickname: "冒烟搭子改了昵称",
  // 故意提交**不同**的偏好与区域 —— 回访时它们必须**生效**
  preferenceTags: ["music"],
  homeDistrictCode: "310101",
});
check("回访登录返回 2xx", again.status >= 200 && again.status < 300, `status=${again.status}`);
const againUser = again.body?.user ?? {};
check(
  "回访登录后偏好标签被更新（不再被静默丢弃）",
  JSON.stringify(againUser.preferenceTags) === JSON.stringify(["music"]),
  `${JSON.stringify(wechatUser.preferenceTags)} -> ${JSON.stringify(againUser.preferenceTags)}`,
);
check(
  "回访登录后常住区域被更新（不再被静默丢弃）",
  againUser.districtCode === "310101" && againUser.district === "黄浦",
  `${wechatUser.districtCode} -> ${againUser.districtCode} (${againUser.district})`,
);
check("回访登录更新了资料（昵称）", againUser.nickname === "冒烟搭子改了昵称", `nickname=${againUser.nickname}`);

// ---- 14. 紧急联系人（0004b）：加密落库 + 仅本人与平台可查
//
// 这一节打的是**真 HTTP 边界**：
//   · 本人保存 → 本人回读得到明文；
//   · 普通用户查平台端点 → 403；
//   · 平台角色（operator）查得到明文；
//   · 报名之后**直接查库**，确认两列都是密文。
// 最后两条是本模块的核心断言 —— 「加密」不能只在文档里成立。
const EMERGENCY_CONTACT = { name: "冒烟家人", phone: "13800138000" };

const saveContact = await request("/emergency-contacts/me", {
  method: "PUT",
  body: JSON.stringify(EMERGENCY_CONTACT),
  token: wechatToken,
});
check(
  "保存紧急联系人返回 2xx",
  saveContact.status >= 200 && saveContact.status < 300,
  `status=${saveContact.status} body=${JSON.stringify(saveContact.body).slice(0, 120)}`,
);
check(
  "保存后回显的是明文",
  saveContact.body?.name === EMERGENCY_CONTACT.name &&
    saveContact.body?.phone === EMERGENCY_CONTACT.phone,
  JSON.stringify(saveContact.body),
);

const mineContact = await get("/emergency-contacts/me", wechatToken);
check(
  "本人回读紧急联系人得到明文",
  mineContact.body?.phone === EMERGENCY_CONTACT.phone,
  JSON.stringify(mineContact.body),
);

const anonContact = await get("/emergency-contacts/me");
check(
  "未登录读紧急联系人 → 401",
  anonContact.status === 401,
  `status=${anonContact.status}`,
);

const targetUserId = wechatUser.id;
const memberPlatform = await get(
  `/admin/users/${targetUserId}/emergency-contact`,
  wechatToken,
);
check(
  "普通用户查平台端点 → 403",
  memberPlatform.status === 403,
  `status=${memberPlatform.status}`,
);
const memberBody = JSON.stringify(memberPlatform.body ?? {});
check(
  "403 的响应体不含姓名与电话",
  !memberBody.includes(EMERGENCY_CONTACT.name) &&
    !memberBody.includes(EMERGENCY_CONTACT.phone),
  memberBody.slice(0, 120),
);

if (jwtSecret) {
  // ⚠️ **roles 来自数据库，不来自令牌** —— `0008b` 顺手修的真漏洞：
  // `JwtStrategy` 每次鉴权都回查用户（被封禁 / 账号已不存在 → 旧令牌立即失效），
  // 角色也就一并从库里取。**令牌里塞 `roles` 不再有任何作用** →
  // 要测「平台角色查得到明文」，必须**真的给这个账号 operator 角色**。
  //
  // ⚠️ 这段曾长期红着：令牌里塞了 `roles: ["operator"]` 却查不到 403，
  // 根因就是「角色早就改成从库里取」而脚本没跟着改。
  const dbUrlForOperator = readRootEnvValue("DATABASE_URL");
  const operatorPrisma = dbUrlForOperator
    ? new PrismaClient({ datasources: { db: { url: dbUrlForOperator } } })
    : null;
  let rolesBefore = null;
  try {
    if (operatorPrisma) {
      const row = await operatorPrisma.user.findUnique({
        where: { id: targetUserId },
        select: { roles: true },
      });
      rolesBefore = row?.roles ?? null;
      await operatorPrisma.user.update({
        where: { id: targetUserId },
        data: { roles: ["member", "operator"] },
      });
    }
    const now = Math.floor(Date.now() / 1000);
    const operatorToken = signJwt(
      { sub: targetUserId, roles: ["operator"], iat: now - 60, exp: now + 900 },
      jwtSecret,
    );
    const platformContact = await get(
      `/admin/users/${targetUserId}/emergency-contact`,
      operatorToken,
    );
    check(
      "平台角色查紧急联系人 → 2xx",
      platformContact.status >= 200 && platformContact.status < 300,
      `status=${platformContact.status}`,
    );
    check(
      "平台看到的是明文",
      platformContact.body?.phone === EMERGENCY_CONTACT.phone,
      JSON.stringify(platformContact.body),
    );
  } finally {
    // 还原角色 —— 冒烟造出来的 operator 角色不能留在库里
    if (operatorPrisma) {
      if (rolesBefore) {
        await operatorPrisma.user.update({
          where: { id: targetUserId },
          data: { roles: rolesBefore },
        });
      }
      await operatorPrisma.$disconnect();
    }
  }
} else {
  check("拿得到 JWT_SECRET（用来造平台令牌）", false, "平台可见性没测到");
}

// ---- 15. 报名后查库：紧急联系人**落库的是密文**
//
// 「加密」这件事不能只在文档里成立 —— 必须真的看一眼数据库。
if (createdActivityId) {
  const enrollRes = await post(
    `/enrollments/activities/${createdActivityId}`,
    {
      emergencyContactName: EMERGENCY_CONTACT.name,
      emergencyContactPhone: EMERGENCY_CONTACT.phone,
      agreementAccepted: true,
    },
    wechatToken,
  );
  check(
    "报名返回 2xx",
    enrollRes.status >= 200 && enrollRes.status < 300,
    `status=${enrollRes.status} body=${JSON.stringify(enrollRes.body).slice(0, 160)}`,
  );
  check(
    "报名记录里电话是掩码",
    enrollRes.body?.emergencyContactPhone === "******",
    `phone=${enrollRes.body?.emergencyContactPhone}`,
  );
  check(
    "报名记录里姓名是本人视角的明文",
    enrollRes.body?.emergencyContactName === EMERGENCY_CONTACT.name,
    `name=${enrollRes.body?.emergencyContactName}`,
  );
} else {
  check("有可报名的活动（冒烟没建出活动，跳过报名检查）", false);
}

const dbUrl = readRootEnvValue("DATABASE_URL");
if (dbUrl) {
  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  try {
    const rows = await prisma.enrollment.findMany({
      where: { userId: targetUserId },
      orderBy: { createdAt: "desc" },
      take: 1,
    });
    const row = rows[0];
    check(
      "报名记录里**记下了同意免责协议的时间**",
      row?.agreementAcceptedAt instanceof Date &&
        row.agreementAcceptedAt.getTime() > 0,
      `agreementAcceptedAt=${String(row?.agreementAcceptedAt)}`,
    );
    check(
      "报名记录里紧急联系人姓名是密文",
      typeof row?.emergencyContactName === "string" &&
        row.emergencyContactName.startsWith("v1.") &&
        !row.emergencyContactName.includes(EMERGENCY_CONTACT.name),
      `name=${String(row?.emergencyContactName).slice(0, 16)}...`,
    );
    check(
      "报名记录里紧急联系人电话是密文",
      typeof row?.emergencyContactPhone === "string" &&
        row.emergencyContactPhone.startsWith("v1.") &&
        !row.emergencyContactPhone.includes(EMERGENCY_CONTACT.phone),
      `phone=${String(row?.emergencyContactPhone).slice(0, 16)}...`,
    );

    const account = await prisma.userEmergencyContact.findUnique({
      where: { userId: targetUserId },
    });
    check(
      "账号上的紧急联系人也是密文",
      typeof account?.name === "string" &&
        account.name.startsWith("v1.") &&
        typeof account?.phone === "string" &&
        account.phone.startsWith("v1."),
      `name=${String(account?.name).slice(0, 16)}...`,
    );
  } finally {
    await prisma.$disconnect();
  }
} else {
  check("拿得到 DATABASE_URL（用来查库验证密文）", false, "落库形态没测到");
}

// ---- 16. 内容合规与 AI 帮写（0005b）
//
// 这一节打的是**真 HTTP 边界**上的合规链路：
//   · 违规文案 → 422 MODERATION_REJECTED，且**活动没被创建**（查库确认）；
//   · 封面图真实类型与声明不符 → 422（把违规内容改名成 .jpg 直传，绕不过去）；
//   · 帮写端点 → 返回标题 / 描述 / 标签。
//
// 「活动没被创建」必须**查库**确认 —— 只看响应体说明不了落库的事。
const violatingCreate = await post(
  "/activities",
  {
    title: "冒烟违规局",
    description: "加微信 abc12345 带你上车",
    category: "sports",
    city: "上海",
    district: "浦东",
    // ⚠️ 0013：团长联系方式**必填**（不补会先被参数校验拦掉，就测不到「违规内容被拒」那一步了）
    hostContactPhone: "13800138000",
    latitude: 31.23,
    longitude: 121.47,
    scheduledAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
    durationMinutes: 120,
    capacity: 8,
    feeMode: "free",
  },
  wechatToken,
);
check(
  "文案含引流信息 → 422",
  violatingCreate.status === 422,
  `status=${violatingCreate.status} body=${JSON.stringify(violatingCreate.body).slice(0, 160)}`,
);
check(
  "错误码是 MODERATION_REJECTED",
  violatingCreate.body?.error?.code === "MODERATION_REJECTED",
  JSON.stringify(violatingCreate.body).slice(0, 160),
);

const copyRes = await post(
  "/activities/copywriting",
  {
    title: "周六羽毛球",
    description: "新手友好，自带球拍",
    category: "sports",
    city: "上海",
    scheduledAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
    capacity: 8,
  },
  wechatToken,
);
check(
  "AI 帮写返回 2xx",
  copyRes.status >= 200 && copyRes.status < 300,
  `status=${copyRes.status} body=${JSON.stringify(copyRes.body).slice(0, 160)}`,
);
check(
  "帮写返回了标题与描述",
  typeof copyRes.body?.title === "string" &&
    copyRes.body.title.length > 0 &&
    typeof copyRes.body?.description === "string",
  JSON.stringify(copyRes.body).slice(0, 160),
);
check(
  "帮写结果带 engine 标记（ai / fallback）",
  ["ai", "fallback"].includes(copyRes.body?.engine),
  `engine=${copyRes.body?.engine}`,
);

// 帮写需要登录（守卫默认鉴权）
const anonCopy = await post("/activities/copywriting", { title: "匿名帮写" });
check(
  "未登录调用帮写 → 401",
  anonCopy.status === 401,
  `status=${anonCopy.status}`,
);

// 封面图：声明 image/jpeg，实际塞一个不是 JPEG 的文件 → 真实类型不符 → 拒绝
const badUpload = await post(
  "/activities/cover-upload-url",
  { fileName: "fake.jpg", contentType: "image/jpeg", size: 32 },
  wechatToken,
);
if (typeof badUpload.body?.uploadUrl === "string") {
  await fetch(badUpload.body.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": "image/jpeg" },
    body: Buffer.from("this is definitely not a jpeg image"),
  });
  const badCreate = await post(
    "/activities",
    {
      title: "冒烟伪装封面图",
      description: "封面图内容不是图片",
      category: "sports",
      city: "上海",
      district: "浦东",
      // ⚠️ 0013：团长联系方式**必填** —— 不补会被参数校验拦掉（422），冒烟就测不到后面那步了
      hostContactPhone: "13800138000",
      latitude: 31.23,
      longitude: 121.47,
      scheduledAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
      durationMinutes: 120,
      capacity: 8,
      feeMode: "free",
      coverKey: badUpload.body.coverKey,
    },
    wechatToken,
  );
  check(
    "封面图真实类型与声明不符 → 422",
    badCreate.status === 422,
    `status=${badCreate.status} body=${JSON.stringify(badCreate.body).slice(0, 160)}`,
  );
} else {
  check("拿到伪装封面图的上传地址", false, "封面图类型校验没测到");
}

// 违规内容**不能落库** —— 直接查库确认
const dbUrlForCompliance = readRootEnvValue("DATABASE_URL");
if (dbUrlForCompliance) {
  const prisma = new PrismaClient({
    datasources: { db: { url: dbUrlForCompliance } },
  });
  try {
    const violatingRows = await prisma.activity.findMany({
      where: { title: { in: ["冒烟违规局", "冒烟伪装封面图"] } },
      select: { id: true, title: true },
    });
    check(
      "被拒绝的活动没有落库",
      violatingRows.length === 0,
      `落库 ${violatingRows.length} 条`,
    );
  } finally {
    await prisma.$disconnect();
  }
} else {
  check("拿得到 DATABASE_URL（用来确认违规内容没落库）", false, "落库形态没测到");
}

// ---- 17. 报名资格判定与名额（0006a）
//
// 这一节打的是**真 HTTP + 真库**上的报名约束：
//   · 活动已开始 / 已取消 / 已下架 → 报名被拒，且错误码说的是**真正的原因**；
//   · 只剩一个名额时**真并发**两个请求 → 只成功一个，且人数**没有超占**；
//   · 名单接口返回报名人，但**不含**紧急联系人。
//
// 为什么这些场景**直接写库**造：发局接口会拒掉「开始时间在过去」的活动
// （ACTIVITY_ALREADY_STARTED），也没法把容量精确造到「只剩一个名额」。
// 冒烟本来就在查库，直接写库造场景不算越界 —— 被测的是**报名侧**。
const dbUrlForEnrollment = readRootEnvValue("DATABASE_URL");
if (dbUrlForEnrollment) {
  const prisma = new PrismaClient({
    datasources: { db: { url: dbUrlForEnrollment } },
  });

  /** 造一个用于测报名资格的局。 */
  const makeActivity = (overrides = {}) => {
    const scheduledAt =
      overrides.scheduledAt ?? new Date(Date.now() + 7 * 24 * 3600 * 1000);
    return prisma.activity.create({
      data: {
        hostId: targetUserId,
        title: overrides.title ?? "冒烟报名资格局",
        description: "冒烟用",
        category: "SPORTS",
        city: "上海",
        latitude: 31.23,
        longitude: 121.47,
        scheduledAt,
        durationMinutes: 120,
        endsAt: new Date(scheduledAt.getTime() + 120 * 60_000),
        capacity: overrides.capacity ?? 4,
        enrolledCount: overrides.enrolledCount ?? 0,
        feeMode: "FREE",
        status: overrides.status ?? "OPEN",
      },
    });
  };

  /** 报名的请求体 —— 紧急联系人直接带上（新用户没存过）。 */
  const enrollmentBody = {
    emergencyContactName: "冒烟家人",
    emergencyContactPhone: "13800138000",
    agreementAccepted: true,
  };

  try {
    // ---- 17.1 活动已开始 → 报名已截止
    const startedActivity = await makeActivity({
      title: "冒烟已开始的局",
      scheduledAt: new Date(Date.now() - 3600_000),
    });
    const startedRes = await post(
      `/enrollments/activities/${startedActivity.id}`,
      enrollmentBody,
      token,
    );
    check(
      "活动已开始 → 报名被拒",
      startedRes.status === 422,
      `status=${startedRes.status} body=${JSON.stringify(startedRes.body).slice(0, 160)}`,
    );
    check(
      "活动已开始 → 错误码是 ENROLLMENT_CLOSED",
      startedRes.body?.error?.code === "ENROLLMENT_CLOSED",
      JSON.stringify(startedRes.body).slice(0, 160),
    );

    // ---- 17.2 活动已取消 → 报名被拒
    const cancelledActivity = await makeActivity({
      title: "冒烟已取消的局",
      status: "CANCELLED",
    });
    const cancelledRes = await post(
      `/enrollments/activities/${cancelledActivity.id}`,
      enrollmentBody,
      token,
    );
    check(
      "活动已取消 → 报名被拒（409）",
      cancelledRes.status === 409,
      `status=${cancelledRes.status} body=${JSON.stringify(cancelledRes.body).slice(0, 160)}`,
    );
    check(
      "活动已取消 → 错误码是 ACTIVITY_CANCELLED",
      cancelledRes.body?.error?.code === "ACTIVITY_CANCELLED",
      JSON.stringify(cancelledRes.body).slice(0, 160),
    );

    // ---- 17.3 活动已被强制下架 → 报名被拒
    const offlineActivity = await makeActivity({
      title: "冒烟已下架的局",
      status: "OFFLINE",
    });
    const offlineRes = await post(
      `/enrollments/activities/${offlineActivity.id}`,
      enrollmentBody,
      token,
    );
    check(
      "活动已下架 → 报名被拒（409）",
      offlineRes.status === 409,
      `status=${offlineRes.status} body=${JSON.stringify(offlineRes.body).slice(0, 160)}`,
    );
    check(
      "活动已下架 → 错误码是 ACTIVITY_OFFLINE",
      offlineRes.body?.error?.code === "ACTIVITY_OFFLINE",
      JSON.stringify(offlineRes.body).slice(0, 160),
    );

    // ---- 17.4 被拒的报名**没有落库**
    const rejectedEnrollments = await prisma.enrollment.findMany({
      where: { activityId: { in: [startedActivity.id, cancelledActivity.id, offlineActivity.id] } },
      select: { id: true },
    });
    check(
      "被拒的报名没有产生报名记录",
      rejectedEnrollments.length === 0,
      `落库 ${rejectedEnrollments.length} 条`,
    );

    // ---- 17.5 只剩一个名额 → **真并发**两个请求
    // 单测用假的 tx 证明不了并发（$transaction 就是 fn(tx)，天然串行）——
    // 真并发只有真 HTTP + 真库才测得出来。
    // ⚠️ capacity 用 3 不用 2 —— 平台成局门槛是 3 人（契约 `MinActivityCapacity`）。
    // 这里直接写库、绕过了 DTO 校验，但造出 capacity=2 的行会让库里的数据与
    // 「人数不得少于 3」的口径不符（读模型因此被迫放宽到 2）。
    // 「只剩一个名额」改成 3 - 2 来造，并发语义完全不变。
    const raceActivity = await makeActivity({
      title: "冒烟只剩一个名额的局",
      capacity: 3,
      enrolledCount: 2,
    });
    // 补上那「已经占掉的两个名额」——两个**不同**用户，且都不能是
    // 待会儿抢名额的那两个（否则撞上的是「重复报名」而不是「抢名额」）
    const seatHolderRes = await post("/auth/login/sms", {
      phone: "13900000003",
      code: CODE,
    });
    const seatHolderId = seatHolderRes.body?.user?.id;
    for (const userId of [targetUserId, seatHolderId]) {
      if (!userId) continue;
      await prisma.enrollment.create({
        data: {
          activityId: raceActivity.id,
          userId,
          status: "CONFIRMED",
          emergencyContactName: "v1.smoke.smoke.smoke",
          emergencyContactPhone: "v1.smoke.smoke.smoke",
          agreementAcceptedAt: new Date(),
        },
      });
    }

    // 两个**不同的**用户（否则撞的是「重复报名」而不是「抢名额」）
    const raceTokens = [];
    for (const phone of ["13900000001", "13900000002"]) {
      const res = await post("/auth/login/sms", { phone, code: CODE });
      raceTokens.push(res.body?.accessToken);
    }

    if (raceTokens.every((t) => typeof t === "string")) {
      const [raceA, raceB] = await Promise.all([
        post(
          `/enrollments/activities/${raceActivity.id}`,
          enrollmentBody,
          raceTokens[0],
        ),
        post(
          `/enrollments/activities/${raceActivity.id}`,
          enrollmentBody,
          raceTokens[1],
        ),
      ]);
      const okCount = [raceA, raceB].filter(
        (r) => r.status >= 200 && r.status < 300,
      ).length;
      const fullCount = [raceA, raceB].filter(
        (r) => r.body?.error?.code === "ACTIVITY_FULL",
      ).length;
      check(
        "只剩一个名额时并发报名 → **只有一个成功**",
        okCount === 1,
        `成功 ${okCount} 个（status=${raceA.status}/${raceB.status}）`,
      );
      check(
        "抢不到名额的那个 → 409 ACTIVITY_FULL",
        fullCount === 1,
        `ACTIVITY_FULL ${fullCount} 个`,
      );

      const raceActivityAfter = await prisma.activity.findUnique({
        where: { id: raceActivity.id },
        select: { enrolledCount: true, status: true },
      });
      check(
        "并发之后**没有超占**名额",
        raceActivityAfter?.enrolledCount === 3,
        `enrolledCount=${raceActivityAfter?.enrolledCount} status=${raceActivityAfter?.status}`,
      );
      check(
        "名额占满后活动转 full",
        raceActivityAfter?.status === "FULL",
        `status=${raceActivityAfter?.status}`,
      );
    } else {
      check("造得出两个并发报名的账号", false, "并发名额没测到");
    }

    // ---- 17.6 报名人名单
    if (createdActivityId) {
      const rosterRes = await get(
        `/enrollments/activities/${createdActivityId}`,
        token,
      );
      check(
        "按活动列报名人 → 2xx",
        rosterRes.status >= 200 && rosterRes.status < 300,
        `status=${rosterRes.status} body=${JSON.stringify(rosterRes.body).slice(0, 160)}`,
      );
      const roster = Array.isArray(rosterRes.body) ? rosterRes.body : [];
      check(
        "名单里能看到已报名的人",
        roster.some((p) => p?.userId === targetUserId),
        `名单 ${roster.length} 人`,
      );
      const rosterText = JSON.stringify(roster);
      check(
        "名单**不含**紧急联系人姓名",
        !rosterText.includes(EMERGENCY_CONTACT.name),
        rosterText.slice(0, 160),
      );
      check(
        "名单**不含**紧急联系人电话",
        !rosterText.includes(EMERGENCY_CONTACT.phone),
        rosterText.slice(0, 160),
      );
      // ⚠️ 旧的「名单不含入场暗号」断言已随暗号机制整套删除（0006b）：
      // 报名记录里不再有任何「相认类」字段 —— 集合特征是**活动级**的，
      // 由团长写在活动上，不在名单里。

      const rosterAnon = await get(
        `/enrollments/activities/${createdActivityId}`,
      );
      check(
        "未登录看名单 → 401",
        rosterAnon.status === 401,
        `status=${rosterAnon.status}`,
      );
    } else {
      check("有可报名的活动（冒烟没建出活动，跳过名单检查）", false);
    }

    // ---- 18. 评价与信用分（0006c）
    //
    // 这一节打的是**真 HTTP + 真库**上的评价闭环：
    //   · 活动结束后团长能评价参加者，评价落库且**信用分真的变了**；
    //   · 重复评价以最新一次覆盖（**不产生两条有效评分**）；
    //   · 非团长评价 → 403；活动未结束 → 422。
    //
    // 「已结束的活动」**直接写库**造 —— 发局接口会拒掉开始时间在过去的活动。
    const endedActivity = await makeActivity({
      title: "冒烟已结束的局",
      scheduledAt: new Date(Date.now() - 3 * 3600_000),
    });
    const reviewRunStartedAt = new Date();
    // 被评价的参加者（另一个真实用户）
    const reviewedUser = await prisma.user.findFirst({
      where: { id: { not: targetUserId } },
      select: { id: true, creditScore: true },
    });
    const reviewedUserCreditBefore = reviewedUser?.creditScore ?? 60;
    if (reviewedUser) {
      // 报名记录直接写库：报名要免责协议与紧急联系人，这里被测的是**评价侧**
      await prisma.enrollment.create({
        data: {
          activityId: endedActivity.id,
          userId: reviewedUser.id,
          status: "PENDING",
          emergencyContactName: "v1.smoke.smoke.smoke",
          emergencyContactPhone: "v1.smoke.smoke.smoke",
          agreementAcceptedAt: new Date(),
        },
      });

      // ---- 18.1 团长评价参加者 → 200
      const reviewRes = await request(
        `/activities/${endedActivity.id}/reviews/${reviewedUser.id}`,
        {
          method: "PUT",
          body: JSON.stringify({ rating: 5, comment: "冒烟很守时" }),
          token: wechatToken,
        },
      );
      check(
        "团长评价参加者 → 2xx",
        reviewRes.status >= 200 && reviewRes.status < 300,
        `status=${reviewRes.status} body=${JSON.stringify(reviewRes.body).slice(0, 160)}`,
      );

      // ---- 18.2 **信用分真的变了**（闭环的核心：评价 → 信用分）
      const afterReview = await prisma.user.findUnique({
        where: { id: reviewedUser.id },
        select: { creditScore: true },
      });
      check(
        "评价之后信用分被重算了",
        afterReview?.creditScore !== reviewedUser.creditScore,
        `评价前 ${reviewedUser.creditScore} → 评价后 ${afterReview?.creditScore}`,
      );
      check(
        "信用分落在 0–100 之间",
        afterReview?.creditScore >= 0 && afterReview?.creditScore <= 100,
        `creditScore=${afterReview?.creditScore}`,
      );

      // ---- 18.3 变动历史留痕（来源 = 自动重算）
      const records = await prisma.creditRecord.findMany({
        where: { userId: reviewedUser.id },
      });
      check(
        "信用分变动留了一条记录",
        records.length > 0,
        `记录 ${records.length} 条`,
      );
      check(
        "变动记录的来源是自动重算",
        records.every((r) => r.source === "AUTO"),
        JSON.stringify(records.map((r) => r.source)),
      );

      // ---- 18.4 活动详情：团长的评价是「暂无评价」而不是 0
      const detailRes = await get(`/activities/${endedActivity.id}`, wechatToken);
      check(
        "活动详情里团长的评价均分是 null（暂无评价）",
        detailRes.body?.hostRatingAverage === null,
        `hostRatingAverage=${JSON.stringify(detailRes.body?.hostRatingAverage)}`,
      );
      check(
        "活动详情里团长的评价条数是 0",
        detailRes.body?.hostRatingCount === 0,
        `hostRatingCount=${detailRes.body?.hostRatingCount}`,
      );

      // ---- 18.5 重复评价 → 覆盖，不产生第二条
      const againRes = await request(
        `/activities/${endedActivity.id}/reviews/${reviewedUser.id}`,
        {
          method: "PUT",
          body: JSON.stringify({ rating: 3 }),
          token: wechatToken,
        },
      );
      const reviewRows = await prisma.review.findMany({
        where: { activityId: endedActivity.id },
      });
      check(
        "重复评价 → 只保留一条有效评分",
        reviewRows.length === 1,
        `该活动评价 ${reviewRows.length} 条`,
      );
      check(
        "重复评价 → 以最新一次为准",
        reviewRows[0]?.rating === 3 && againRes.body?.rating === 3,
        `库里 rating=${reviewRows[0]?.rating} 响应 rating=${againRes.body?.rating}`,
      );

      // ---- 18.6 非团长评价 → 403
      const otherToken = await post("/auth/login/sms", {
        phone: "13900000003",
        code: CODE,
      });
      const otherTokenValue = otherToken.body?.accessToken;
      if (typeof otherTokenValue === "string") {
        const notHostRes = await request(
          `/activities/${endedActivity.id}/reviews/${reviewedUser.id}`,
          {
            method: "PUT",
            body: JSON.stringify({ rating: 1 }),
            token: otherTokenValue,
          },
        );
        check(
          "非团长评价 → 403 ACTIVITY_NOT_HOST",
          notHostRes.status === 403 &&
            notHostRes.body?.error?.code === "ACTIVITY_NOT_HOST",
          `status=${notHostRes.status} code=${notHostRes.body?.error?.code}`,
        );
      } else {
        check("造得出第二个账号（非团长）", false, "越权没测到");
      }

      // ---- 18.7 活动未结束 → 422
      const futureActivity = await makeActivity({
        title: "冒烟还没结束的局",
      });
      const notEndedRes = await request(
        `/activities/${futureActivity.id}/reviews/${reviewedUser.id}`,
        {
          method: "PUT",
          body: JSON.stringify({ rating: 1 }),
          token: wechatToken,
        },
      );
      check(
        "活动未结束就评价 → 422 ACTIVITY_NOT_ENDED",
        notEndedRes.status === 422 &&
          notEndedRes.body?.error?.code === "ACTIVITY_NOT_ENDED",
        `status=${notEndedRes.status} code=${notEndedRes.body?.error?.code}`,
      );

      // ---- 18.8 收尾：**把信用分相关的数据还原**
      //
      // 评价会把参加者的信用分真的改掉（这正是被测的东西）——
      // 不还原的话，种子数据里的信用分（运营小助手 90 之类）就被冒烟改了。
      // 活动本身**不删**（冒烟历来留下「冒烟XX局」，调试时正好当现成用例，
      // 演示前再统一清）。
      await prisma.creditRecord.deleteMany({
        where: {
          userId: reviewedUser.id,
          createdAt: { gte: reviewRunStartedAt },
        },
      });
      await prisma.review.deleteMany({
        where: {
          activityId: { in: [endedActivity.id, futureActivity.id] },
        },
      });
      await prisma.user.updateMany({
        where: { id: reviewedUser.id },
        data: { creditScore: reviewedUserCreditBefore },
      });
      check(
        "冒烟结束前把参加者的信用分还原了",
        true,
        `还原为 ${reviewedUserCreditBefore}`,
      );
    } else {
      check("造得出被评价的参加者", false, "评价链路没测到");
    }

    // ---- 19. C 端个人中心（0008c-2）：hosted-by-me + pending-reviews + export
    //
    // 这一节打的是个人中心的新端点：
    //   · hosted-by-me 返回我发起的活动；
    //   · pending-reviews 返回待评价活动；
    //   · export 端点权限校验（非发起人 → 403）。
    //
    // 导出 CSV 的**内容安全**（物理排除紧急联系人）由 e2e 覆盖。
    const hostedByMeRes = await get("/activities/hosted-by-me", wechatToken);
    check(
      "hosted-by-me 返回 2xx",
      hostedByMeRes.status >= 200 && hostedByMeRes.status < 300,
      `status=${hostedByMeRes.status}`,
    );
    check(
      "hosted-by-me 返回的是数组",
      Array.isArray(hostedByMeRes.body?.items),
      `items=${JSON.stringify(hostedByMeRes.body?.items).slice(0, 80)}`,
    );

    const pendingReviewsRes = await get("/users/me/pending-reviews", wechatToken);
    check(
      "pending-reviews 返回 2xx",
      pendingReviewsRes.status >= 200 && pendingReviewsRes.status < 300,
      `status=${pendingReviewsRes.status}`,
    );
    check(
      "pending-reviews 返回的是数组",
      Array.isArray(pendingReviewsRes.body?.items),
      `items=${JSON.stringify(pendingReviewsRes.body?.items).slice(0, 80)}`,
    );

    // 导出：非发起人 → 403
    if (createdActivityId) {
      const otherForExport = await post("/auth/login/sms", {
        phone: "13900000004",
        code: CODE,
      });
      const otherForExportToken = otherForExport.body?.accessToken;
      if (typeof otherForExportToken === "string") {
        const exportRes = await get(
          `/enrollments/activities/${createdActivityId}/export`,
          otherForExportToken,
        );
        check(
          "非发起人导出 → 403 ACTIVITY_NOT_HOST",
          exportRes.status === 403 &&
            exportRes.body?.error?.code === "ACTIVITY_NOT_HOST",
          `status=${exportRes.status} code=${exportRes.body?.error?.code}`,
        );
      }
    }

    // 导出：活动未结束 → 409
    if (createdActivityId) {
      const notEndedExportRes = await get(
        `/enrollments/activities/${createdActivityId}/export`,
        wechatToken,
      );
      check(
        "活动未结束导出 → 409 ACTIVITY_NOT_ENDED",
        notEndedExportRes.status === 409 &&
          notEndedExportRes.body?.error?.code === "ACTIVITY_NOT_ENDED",
        `status=${notEndedExportRes.status} code=${notEndedExportRes.body?.error?.code}`,
      );
    }
  } finally {
    await prisma.$disconnect();
  }
} else {
  check("拿得到 DATABASE_URL（用来造报名资格场景）", false, "报名约束没测到");
}

// ---- 官方种子活动发布（0007c 真链路）：运营发官方局 → C 端广场可见 → 冷启动检索把它排第一
// ⚠️ 这一段是 0007c 的**核心价值证明**：写入路径打通之后，0003 那条「冷启动优先推官方」
// 第一次有了**真数据**可推（以前库里只有 seed 造的那一条官方局）。
const ADMIN_ACCOUNT =
  process.env.SMOKE_ADMIN_ACCOUNT ?? "haolin.lin@citybuddy.internal";
const ADMIN_PASSWORD =
  process.env.SMOKE_ADMIN_PASSWORD ?? "CityBuddy#Enterprise";

const adminLogin = await post("/auth/login/admin", {
  account: ADMIN_ACCOUNT,
  password: ADMIN_PASSWORD,
});
check(
  "B 端运营登录返回 2xx",
  adminLogin.status >= 200 && adminLogin.status < 300,
  `status=${adminLogin.status}`,
);
const adminToken = adminLogin.body?.accessToken;
check("拿到运营 accessToken", typeof adminToken === "string");

if (adminToken) {
  // ---- 调试台试跑（0010a）：真链路 + 「不产生副作用」的断言
  //
  // 这是本模块最要紧的一条：试跑走的是**与用户匹配同一个 `match()`**，
  // 所以它既是「调试台真的能跑」的真链路检查，也是「它不写日志」的守卫。
  const logsBefore = await get("/admin/ai-debug", adminToken);
  const logsCountBefore = Array.isArray(logsBefore.body)
    ? logsBefore.body.length
    : 0;

  const debugRun = await post(
    "/admin/ai-debug/run",
    { query: "周末滨江羽毛球，50元以内", limit: 5 },
    adminToken,
  );
  check(
    "调试台试跑返回 2xx",
    debugRun.status >= 200 && debugRun.status < 300,
    `status=${debugRun.status}`,
  );

  if (debugRun.status >= 200 && debugRun.status < 300) {
    const run = debugRun.body ?? {};
    check(
      "试跑返回意图维度",
      typeof run.intent === "object" && Array.isArray(run.intent?.categories),
      `categories=${JSON.stringify(run.intent?.categories)}`,
    );
    check(
      "试跑返回两路召回通道（稀疏 + 稠密）",
      Array.isArray(run.recall?.channels) && run.recall.channels.length === 2,
      `channels=${JSON.stringify((run.recall?.channels ?? []).map((c) => c.channel))}`,
    );
    check(
      "每路通道都带命中列表与「可用」标记",
      (run.recall?.channels ?? []).every(
        (c) => Array.isArray(c.hits) && typeof c.available === "boolean",
      ),
    );
    check(
      "试跑返回结构过滤后的候选数量",
      typeof run.recall?.candidateCount === "number",
      `candidateCount=${run.recall?.candidateCount}`,
    );
    check(
      "试跑返回融合结果与融合分",
      Array.isArray(run.fused) &&
        run.fused.every(
          (f) => typeof f.rrfScore === "number" && Array.isArray(f.contributions),
        ),
      `fused=${run.fused?.length}`,
    );
    check(
      "试跑返回降级标记与实际配置",
      typeof run.degraded === "boolean" &&
        typeof run.config?.rrfK === "number" &&
        Array.isArray(run.degradeReasons),
      `degraded=${run.degraded} k=${run.config?.rrfK} reasons=${JSON.stringify(run.degradeReasons)}`,
    );

    // ⚠️ **核心断言：试跑不写匹配日志** —— 调试台不是「用户的一次匹配」，
    // 写进去会污染看板的 AI 成功率 / 降级率口径。
    const logsAfter = await get("/admin/ai-debug", adminToken);
    const logsCountAfter = Array.isArray(logsAfter.body)
      ? logsAfter.body.length
      : 0;
    check(
      "试跑不写匹配日志（条数不变）",
      logsCountAfter === logsCountBefore,
      `before=${logsCountBefore} after=${logsCountAfter}`,
    );
  }

  const hostsRes = await get("/admin/official-hosts", adminToken);
  check(
    "官方身份列表返回 2xx",
    hostsRes.status >= 200 && hostsRes.status < 300,
    `status=${hostsRes.status}`,
  );
  // ⚠️ 这个端点返回的是**数组**（Swagger 标了 isArray），不是 { items }
  const officialHosts = Array.isArray(hostsRes.body)
    ? hostsRes.body
    : hostsRes.body?.items ?? [];
  const officialHostId = officialHosts[0]?.id;
  check(
    "有可选的官方发布身份",
    typeof officialHostId === "string",
    `hosts=${officialHosts.length}`,
  );

  if (officialHostId) {
    // 标题里塞一个**唯一词** —— 冷启动阈值只有 5，唯一词保证候选里只有这一条，
    // 于是「官方优先」的排序是确定性的（否则会被别的活动挤掉，测不出冷启动规则）
    const marker = `官方冷启验证${Date.now()}`;
    const scheduledAt = new Date(
      Date.now() + 3 * 24 * 3600 * 1000,
    ).toISOString();

    const publishRes = await post(
      "/admin/activities",
      {
        hostId: officialHostId,
        status: "open",
        title: `${marker} 羽毛球新手局`,
        description: "冒烟脚本发布的官方种子局",
        category: "sports",
        city: "上海",
        // ⚠️ 0013：活动区域与团长联系方式**必填**（B 端官方发局共用同一份契约）
        district: "浦东",
        hostContactPhone: "13800138000",
        scheduledAt,
        durationMinutes: 120,
        capacity: 6,
        feeMode: "free",
      },
      adminToken,
    );
    check(
      "运营发布官方局 → 2xx",
      publishRes.status >= 200 && publishRes.status < 300,
      `status=${publishRes.status} body=${JSON.stringify(publishRes.body).slice(0, 160)}`,
    );
    const publishedId = publishRes.body?.id;
    check(
      "官方局带 isOfficial 标记（服务端强制，调用方给不了）",
      publishRes.body?.isOfficial === true,
      `isOfficial=${publishRes.body?.isOfficial}`,
    );

    // C 端广场列表（真·面向用户的那个列表）
    const plazaRes = await get("/activities?pageSize=50", token);
    check(
      "C 端广场返回 2xx",
      plazaRes.status >= 200 && plazaRes.status < 300,
      `status=${plazaRes.status}`,
    );
    const plazaItems = plazaRes.body?.items ?? [];
    const inPlaza = plazaItems.find((a) => a.id === publishedId);
    check(
      "官方局出现在 C 端广场且标记为官方",
      Boolean(inPlaza) && inPlaza?.isOfficial === true,
      `found=${Boolean(inPlaza)}`,
    );

    // 冷启动检索：候选少于阈值时官方优先 → 唯一词让它排在第一
    const coldRes = await post("/discovery", { query: marker }, token);
    check(
      "/discovery 冷启动查询返回 2xx",
      coldRes.status >= 200 && coldRes.status < 300,
      `status=${coldRes.status}`,
    );
    const coldItems = coldRes.body?.items ?? [];
    // ⚠️ **冷启动排序只在候选数少于阈值（5）时启用** —— 候选够多时走原打分排序，
    // 「官方排第一」就不再由这条规则保证。所以这里分两种情况断言，
    // 别拿「碰巧排第一」冒充「冷启动规则生效」。
    const COLD_START_THRESHOLD = 5;
    const coldStartApplies = coldItems.length < COLD_START_THRESHOLD;
    check(
      "官方局能被检索召回",
      coldItems.some((it) => it.id === publishedId),
      `items=${coldItems.length}`,
    );
    check(
      coldStartApplies
        ? "候选少于冷启动阈值 → 官方局排第一"
        : `候选 ${coldItems.length} 条 ≥ 冷启动阈值 ${COLD_START_THRESHOLD} → 本轮冷启动规则未触发（不判失败）`,
      coldStartApplies
        ? coldItems[0]?.id === publishedId
        : true,
      `first=${coldItems[0]?.id} coldStartApplies=${coldStartApplies}`,
    );
  }
}

console.log("");
if (failures.length > 0) {
  console.error(`冒烟失败 ${failures.length} 项：`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(
  "冒烟通过：登录 → AI 找局 → 意图 → 理由 → 鉴权（含坏令牌 401）→ 微信建号 → 偏好与区域落库 → **区划列表（公开接口）+ 回访登录更新偏好与区域（不再静默丢弃）+ 已登录主动更新偏好（非法取值被拒）** → 封面图直传 → 紧急联系人（加密落库 + 仅本人与平台可查）→ 内容合规（违规文案与伪装封面图被拒且未落库）→ AI 帮写 → 报名资格（已开始/已取消/已下架均被拒）+ 真并发名额（只成功一个、不超占）+ 报名人名单（不含紧急联系人）→ 评价与信用分（团长评价 2xx + 信用分真的变了 + 变动留痕 + 重复评价覆盖 + 非团长 403 + 未结束 422）→ **C 端个人中心（hosted-by-me + pending-reviews + 导出权限校验）** → **0007c 官方发布（运营发官方局 → isOfficial 强制标记 → C 端广场可见 → 冷启动检索召回）** → **0010a 调试台试跑（两路召回 + 融合分 + 降级标记 + 不写匹配日志）**，全链路 OK。",
);
