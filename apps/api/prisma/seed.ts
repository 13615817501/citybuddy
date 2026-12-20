import { PrismaClient } from "@prisma/client";
import {
  SHANGHAI,
  cityCodeOfDistrict,
  divisionByCode,
  districtCodeOf,
} from "../src/common/geo/districts";
import { encryptPhone, hashPhone } from "../src/common/crypto/phone-crypto";
import { hashPassword } from "../src/common/crypto/password-hash";
import { loadRootEnv } from "../src/scripts/load-env";

loadRootEnv();

const prisma = new PrismaClient();

/**
 * 演示运营账号的登录凭证。
 *
 * ⚠️ **与 B 端设计稿（`docs/design/screens/b-end/01-admin-login.html`）里的示例一致** ——
 * 演示时按稿子里的账号密码就能登进去，不用现查。
 *
 * ⚠️ **这是开发种子数据**，密码是公开的（设计稿里也写着）——
 * 生产环境绝不能有这一行。
 */
const ADMIN_ACCOUNT = "haolin.lin@citybuddy.internal";
const ADMIN_PASSWORD = "CityBuddy#Enterprise";

/**
 * 官方发布身份（0007c）—— B 端发官方局时只能选这几个。
 *
 * ⚠️ **它们必须是 `users` 里的真实行**，不能是配置里的字符串：
 * `activities.host_id` 是指向 users 的外键，而 C 端要展示宿主的
 * 昵称 / 头像 / 信用分 / 评价均分 —— 全部从那一行读出来。
 *
 * ⚠️ **刻意不给手机号、不给 `account`/`passwordHash`** ——
 * 这三个账号是「发布身份」，不是「能登录的人」：
 * - 没手机号 → C 端短信登录（按 `phone_hash` upsert）撞不到它们
 * - 没账号密码 → B 端登不进它们
 * `openid` 用 `seed_official_*` 这种不可能与真实微信 openid 撞上的值。
 *
 * ⚠️ **三个身份给同一个信用分** —— 冷启动排序是「官方优先 → 其次信用分降序」
 * （`discovery.service.ts` 的 `applyColdStartOrder`），给不同分值等于引入一个
 * 没有产品依据的排序差异（design.md Open Question 1）。
 */
const OFFICIAL_HOSTS = [
  {
    key: "club",
    openid: "seed_official_club",
    nickname: "CityBuddy 官方搭子俱乐部",
    preferenceTags: ["other", "culture"],
  },
  {
    key: "sports",
    openid: "seed_official_sports",
    nickname: "官方周末运动分会",
    preferenceTags: ["sports", "outdoor"],
  },
  {
    key: "tasting",
    openid: "seed_official_tasting",
    nickname: "官方探店体验社",
    preferenceTags: ["food"],
  },
] as const;

/** 官方身份的键 —— `SeedActivity.officialIdentity` 用它指定挂哪个身份 */
type OfficialIdentityKey = (typeof OFFICIAL_HOSTS)[number]["key"];

/** 官方身份的统一信用分（理由见上） */
const OFFICIAL_CREDIT_SCORE = 96;

/**
 * 种子用户的手机号 —— **存的是密文 + 摘要**，不是明文。
 *
 * `users.phone` 现在存 AES-GCM 密文，唯一性由 `users.phone_hash`（HMAC 摘要）承担。
 * 种子数据也必须走同一条路 —— 否则库里会留下一批「看起来是明文」的脏数据，
 * 解不开、也查不到。
 */
function seededPhone(plain: string): { phone: string; phoneHash: string } {
  const key = process.env.PHONE_ENCRYPTION_KEY ?? "";
  if (!key) {
    throw new Error(
      "缺少 PHONE_ENCRYPTION_KEY —— 种子数据要写加密手机号。" +
        "生成：node -e \"console.log(require('crypto').randomBytes(32).toString('base64'))\"",
    );
  }
  return { phone: encryptPhone(plain, key), phoneHash: hashPhone(plain, key) };
}

/**
 * 种子数据 —— 评测集的候选集。
 *
 * 刻意做出的多样性（评测三路召回需要能区分的分布）：
 *   · 7 个类别（sports / food / outdoor / culture / boardgame / study / other）
 *   · 5 个区域（浦东 / 徐汇 / 静安 / 黄浦 / 杨浦 / 虹口…）
 *   · 3 档价格（免费 / 20–60 元 / 80–200 元）
 *   · 3 个边界样本：已满员、已结束、官方种子活动
 *
 * `daysFromSaturday` 相对「最近的周六」计算，重复执行 seed 会刷新时间，保证活动始终在未来。
 * 锚定到周六是为了让每个活动落在**稳定的星期几** —— 否则「周末」「晚上」「白天」这类
 * 时间约束的评测结果会随运行日期漂移，不可复现。
 */
interface SeedActivity {
  id: string;
  title: string;
  description: string;
  category:
    "SPORTS" | "FOOD" | "OUTDOOR" | "CULTURE" | "BOARDGAME" | "STUDY" | "OTHER";
  tags: string[];
  district: string;
  address: string;
  latitude: number;
  longitude: number;
  /** 相对「最近的周六」的天数偏移（0=周六 1=周日 2=周一 …，负数=上周） */
  daysFromSaturday: number;
  hour: number;
  durationMinutes: number;
  capacity: number;
  enrolledCount: number;
  feeCents: number;
  feeMode: "FREE" | "AA" | "FIXED";
  isOfficial?: boolean;
  /**
   * 官方活动挂在哪个官方身份下（仅 `isOfficial: true` 时有意义）。
   * 省略时默认挂「官方搭子俱乐部」（综合类）。
   */
  officialIdentity?: OfficialIdentityKey;
  status?: "OPEN" | "FULL" | "COMPLETED";
  /** 场地设施说明（详情页地点行下方的副标题） */
  venueNotes?: string;
  /** 装备清单（详情页「装备自备与提供清单」区块） */
  equipmentNotes?: string;
  /** 集合特征（团长自填的线下相认依据） */
  meetingFeature?: string;
}

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

/**
 * 最近的周六（今天若是周六则取今天）。
 *
 * ⚠️ **「今天若是周六」有个坑**：`daysFromSaturday: 0` 的活动（今早 09:00 那批）
 * 在**当天上午**就结束了，而广场列表按 `endsAt > now` 过滤
 * （`activity.repository.ts` + 前端 `isListableActivity` 两道）
 * → 它们**当天就查不到**，连官方种子活动也会消失。
 * → `seedAnchor()` 会在这种情况下把锚点顺延一周。
 */
function nextSaturday(): Date {
  const now = new Date();
  const saturday = new Date(now);
  saturday.setDate(now.getDate() + ((6 - now.getDay() + 7) % 7));
  saturday.setHours(0, 0, 0, 0);
  return saturday;
}

/** 某个活动在锚点上的**开始时刻**。 */
function scheduledAtOf(anchor: Date, a: SeedActivity): Date {
  const scheduledAt = new Date(anchor.getTime() + a.daysFromSaturday * DAY);
  scheduledAt.setHours(a.hour, 0, 0, 0);
  return scheduledAt;
}

/** 某个活动在锚点上的**结束时刻**（= 开始 + 时长，与后端同一条算式）。 */
function endsAtOf(anchor: Date, a: SeedActivity): Date {
  return new Date(
    scheduledAtOf(anchor, a).getTime() + a.durationMinutes * 60_000,
  );
}

/**
 * 种子活动的锚点 —— 「最近的周六」，**但 day-0 的活动必须还没结束**。
 *
 * ⚠️ **为什么要多这一步**：`nextSaturday()` 在「今天是周六」时返回**今天**，
 * 于是 day-0 的活动（今早 09:00 那批）在当天上午就结束 → 广场列表
 * 按 `endsAt > now` 过滤 → **它们当天就查不到**（实测：周六下午跑 seed，
 * 官方种子活动已经从广场消失了）。
 * → day-0 活动已结束时，锚点**顺延一周**。
 *   顺延**不改变星期几**，所以「周末 / 晚上 / 白天」这类时间约束仍可复现。
 */
function seedAnchor(activities: SeedActivity[]): Date {
  const now = new Date();
  const saturday = nextSaturday();

  // day-0 活动里**最早结束**的那个 —— 锚点必须让它还在未来
  // ⚠️ 用**毫秒数**累加，别用 `new Date(Infinity)` 当初值 ——
  // 那是 Invalid Date（getTime() 返回 NaN），任何比较都是 false，
  // 「顺延一周」的分支就永远不会触发（踩过）。
  const day0 = activities.filter((a) => a.daysFromSaturday === 0);
  const earliestDay0End = day0.reduce((min, a) => {
    const end = endsAtOf(saturday, a).getTime();
    return end < min ? end : min;
  }, Number.POSITIVE_INFINITY);

  if (earliestDay0End <= now.getTime()) {
    saturday.setDate(saturday.getDate() + 7);
  }
  return saturday;
}

const ACTIVITIES: SeedActivity[] = [
  // ---------------------------------------------------------- 运动
  {
    id: "00000000-0000-4000-8000-000000000001",
    title: "周六滨江羽毛球新手局",
    description: "新手友好，包场地，装备可租。打完一起吃个饭。",
    category: "SPORTS",
    tags: ["羽毛球", "新手", "周末"],
    district: "浦东",
    address: "滨江大道 100 号 3 号场",
    venueNotes: "配备中央空调、淋浴更衣室及地下停车场",
    equipmentNotes:
      "需自备羽毛球拍（穿平底运动鞋）；团长统一提供尤尼克斯羽毛球（YONEX AS-05）及急救创口贴。",
    meetingFeature: "穿蓝色冲锋衣，在 3 号场门口等，手里拿一副红柄球拍",
    latitude: 31.226,
    longitude: 121.501,
    daysFromSaturday: 0,
    hour: 9,
    durationMinutes: 120,
    capacity: 8,
    enrolledCount: 5,
    feeCents: 4000,
    feeMode: "FIXED",
    isOfficial: true,
    // 羽毛球 → 挂「官方周末运动分会」（语义对得上；设计稿 B04 的示例局也是羽毛球）
    officialIdentity: "sports",
  },
  {
    id: "00000000-0000-4000-8000-000000000002",
    title: "五角场篮球半场",
    description: "半场 3v3，不会也能打，先到先分边。",
    category: "SPORTS",
    tags: ["篮球", "半场"],
    district: "杨浦",
    address: "五角场邯郸路 216 号篮球公园",
    meetingFeature: "戴鸭舌帽、背黑色双肩包，在篮球公园北侧入口",
    latitude: 31.303,
    longitude: 121.518,
    daysFromSaturday: 2,
    hour: 19,
    durationMinutes: 90,
    capacity: 10,
    enrolledCount: 7,
    feeCents: 1500,
    feeMode: "AA",
  },
  {
    id: "00000000-0000-4000-8000-000000000003",
    title: "徐汇滨江夜跑 5km",
    description: "配速 6 分左右，跑完拉伸。",
    category: "SPORTS",
    tags: ["跑步", "夜跑"],
    district: "徐汇",
    address: "徐汇滨江龙腾大道",
    meetingFeature: "穿荧光绿 T 恤、戴头灯，在龙腾大道 3 号灯柱下集合",
    latitude: 31.196,
    longitude: 121.452,
    daysFromSaturday: 1,
    hour: 20,
    durationMinutes: 75,
    capacity: 12,
    enrolledCount: 4,
    feeCents: 0,
    feeMode: "FREE",
  },
  {
    id: "00000000-0000-4000-8000-000000000004",
    title: "浦东世纪公园骑行",
    description: "环湖一圈约 8 公里，租車现场有。",
    category: "SPORTS",
    tags: ["骑行", "户外"],
    district: "浦东",
    address: "世纪公园 1 号门",
    latitude: 31.215,
    longitude: 121.548,
    daysFromSaturday: 3,
    hour: 8,
    durationMinutes: 150,
    capacity: 10,
    enrolledCount: 6,
    feeCents: 3000,
    feeMode: "FIXED",
  },
  {
    id: "00000000-0000-4000-8000-000000000005",
    title: "静安飞盘夜场",
    description: "会带飞盘，手把手教，欢迎新手。",
    category: "SPORTS",
    tags: ["飞盘", "新手"],
    district: "静安",
    address: "大宁公园 7 号门",
    latitude: 31.28,
    longitude: 121.45,
    daysFromSaturday: 4,
    hour: 19,
    durationMinutes: 120,
    capacity: 12,
    enrolledCount: 9,
    feeCents: 2000,
    feeMode: "AA",
  },

  // ---------------------------------------------------------- 饭局
  {
    id: "00000000-0000-4000-8000-000000000006",
    title: "新天地小酒馆探店",
    description: "不拼酒，随便聊，来的都是搭子。",
    category: "FOOD",
    tags: ["探店", "安静"],
    district: "黄浦",
    address: "新天地南里 广场 3F",
    latitude: 31.22,
    longitude: 121.475,
    daysFromSaturday: 2,
    hour: 19,
    durationMinutes: 180,
    capacity: 10,
    enrolledCount: 8,
    feeCents: 12800,
    feeMode: "FIXED",
  },
  {
    id: "00000000-0000-4000-8000-000000000007",
    title: "徐家汇火锅局",
    description: "凑 6 个人点一个锅，人均 70。",
    category: "FOOD",
    tags: ["火锅", "吃饭"],
    district: "徐汇",
    address: "徐家汇美罗城 6F",
    latitude: 31.194,
    longitude: 121.437,
    daysFromSaturday: 3,
    hour: 18,
    durationMinutes: 120,
    capacity: 6,
    enrolledCount: 5,
    feeCents: 7000,
    feeMode: "AA",
  },
  {
    id: "00000000-0000-4000-8000-000000000008",
    title: "静安寺手冲咖啡局",
    description: "带自己的豆子也行，纯聊天不聊工作。",
    category: "FOOD",
    tags: ["咖啡", "聊天"],
    district: "静安",
    address: "静安寺地铁站 4 号口 咖啡店",
    latitude: 31.224,
    longitude: 121.445,
    daysFromSaturday: 1,
    hour: 14,
    durationMinutes: 120,
    capacity: 8,
    enrolledCount: 2,
    feeCents: 4500,
    feeMode: "AA",
  },
  {
    id: "00000000-0000-4000-8000-000000000009",
    title: "虹口烧烤局",
    description: "下班直接过来，先到先点。",
    category: "FOOD",
    tags: ["烧烤", "下班"],
    district: "虹口",
    address: "虹口足球场 3 号门旁",
    latitude: 31.28,
    longitude: 121.44,
    daysFromSaturday: 4,
    hour: 18,
    durationMinutes: 150,
    capacity: 10,
    enrolledCount: 6,
    feeCents: 7500,
    feeMode: "AA",
  },

  // ---------------------------------------------------------- 户外
  {
    id: "00000000-0000-4000-8000-000000000010",
    title: "共青森林公园徒步",
    description: "轻装走一圈，秋天很适合。",
    category: "OUTDOOR",
    tags: ["徒步", "轻装"],
    district: "虹口",
    address: "共青森林公园 南门",
    latitude: 31.28,
    longitude: 121.44,
    daysFromSaturday: 8,
    hour: 9,
    durationMinutes: 180,
    capacity: 15,
    enrolledCount: 7,
    feeCents: 0,
    feeMode: "FREE",
  },
  {
    id: "00000000-0000-4000-8000-000000000011",
    title: "滴水湖露营",
    description: "自带帐篷，条件简陋但氛围好。",
    category: "OUTDOOR",
    tags: ["露营", "过夜"],
    district: "临港",
    address: "滴水湖 环湖西一路",
    latitude: 30.9,
    longitude: 121.93,
    daysFromSaturday: 10,
    hour: 14,
    durationMinutes: 600,
    capacity: 8,
    enrolledCount: 3,
    feeCents: 8000,
    feeMode: "FIXED",
  },
  {
    id: "00000000-0000-4000-8000-000000000012",
    title: "苏州河 city walk",
    description: "沿着河走一段，顺路拍照。",
    category: "OUTDOOR",
    tags: ["citywalk", "拍照"],
    district: "静安",
    address: "苏州河 昌平路桥",
    latitude: 31.245,
    longitude: 121.44,
    daysFromSaturday: 5,
    hour: 15,
    durationMinutes: 150,
    capacity: 12,
    enrolledCount: 6,
    feeCents: 0,
    feeMode: "FREE",
  },

  // ---------------------------------------------------------- 文化 / 桌游 / 学习
  {
    id: "00000000-0000-4000-8000-000000000013",
    title: "西岸美术馆看展",
    description: "当期是摄影展，看完可以一起喝咖啡。",
    category: "CULTURE",
    tags: ["看展", "艺术"],
    district: "徐汇",
    address: "徐汇滨江 龙腾大道 2555 号",
    latitude: 31.184,
    longitude: 121.466,
    daysFromSaturday: 0,
    hour: 14,
    durationMinutes: 150,
    capacity: 8,
    enrolledCount: 3,
    feeCents: 6000,
    feeMode: "FIXED",
  },
  {
    id: "00000000-0000-4000-8000-000000000014",
    title: "静安剧本杀",
    description: "本子随便挑，四个小时。",
    category: "BOARDGAME",
    tags: ["剧本杀", "桌游"],
    district: "静安",
    address: "静安大悦城 8F",
    latitude: 31.226,
    longitude: 121.452,
    daysFromSaturday: 2,
    hour: 13,
    durationMinutes: 240,
    capacity: 6,
    enrolledCount: 4,
    feeCents: 9000,
    feeMode: "FIXED",
  },
  {
    id: "00000000-0000-4000-8000-000000000015",
    title: "徐家汇桌游夜",
    description: "带重策和轻策都有，新手友好。",
    category: "BOARDGAME",
    tags: ["桌游", "轻策"],
    district: "徐汇",
    address: "徐汇日月光 5F",
    latitude: 31.196,
    longitude: 121.436,
    daysFromSaturday: 4,
    hour: 19,
    durationMinutes: 240,
    capacity: 8,
    enrolledCount: 3,
    feeCents: 5000,
    feeMode: "AA",
  },
  {
    id: "00000000-0000-4000-8000-000000000016",
    title: "图书馆考研搭子",
    description: "各学各的，中途一起吃饭。",
    category: "STUDY",
    tags: ["自习", "考研"],
    district: "黄浦",
    address: "上海图书馆 东馆 3F",
    latitude: 31.232,
    longitude: 121.489,
    daysFromSaturday: 3,
    hour: 9,
    durationMinutes: 300,
    capacity: 10,
    enrolledCount: 4,
    feeCents: 0,
    feeMode: "FREE",
  },
  {
    id: "00000000-0000-4000-8000-000000000017",
    title: "城市漫游：老建筑打卡",
    description: "走一条线路，看六栋老房子。",
    category: "OTHER",
    tags: ["老建筑", "散步"],
    district: "虹口",
    address: "多伦路文化名人街",
    latitude: 31.263,
    longitude: 121.481,
    daysFromSaturday: 5,
    hour: 15,
    durationMinutes: 180,
    capacity: 10,
    enrolledCount: 2,
    feeCents: 0,
    feeMode: "FREE",
  },

  // ---------------------------------------------------------- 边界样本
  {
    id: "00000000-0000-4000-8000-000000000018",
    title: "黄浦拼球局（已满员）",
    description: "本局已满，可关注下一场。",
    category: "SPORTS",
    tags: ["拼球", "已满"],
    district: "黄浦",
    address: "复兴公园 篮球场",
    latitude: 31.215,
    longitude: 121.472,
    daysFromSaturday: 1,
    hour: 20,
    durationMinutes: 90,
    capacity: 4,
    enrolledCount: 4,
    feeCents: 3000,
    feeMode: "AA",
    status: "FULL",
  },
  {
    id: "00000000-0000-4000-8000-000000000019",
    title: "上周末的骑行局（已结束）",
    description: "本局已结束，仅用于验证状态过滤。",
    category: "SPORTS",
    tags: ["骑行", "已结束"],
    district: "浦东",
    address: "世纪公园 1 号门",
    latitude: 31.215,
    longitude: 121.548,
    daysFromSaturday: -7,
    hour: 8,
    durationMinutes: 150,
    capacity: 10,
    enrolledCount: 8,
    feeCents: 3000,
    feeMode: "FIXED",
    status: "COMPLETED",
  },

  // ---------------------------------------------------------- 杭州（0012）
  //
  // ⚠️ **这些活动是杭州的** —— 城市由「区」反查得出（`cityCodeOfDistrict`），
  // 活动结构里**不写城市**。加下一个城市时照样只加活动、不改结构。
  //
  // ⚠️ **标题里不得出现 `e2e` / `冒烟` / 违禁词标记** ——
  // 2026-11-15 的评测报告 §1.1 记了这个坑：6 条冒烟活动占了 top10 的位置，
  // 把基线测歪了（那时得先删干净再跑评测）。本轮的杭州活动是**真数据**。
  //
  // ⚠️ **`daysFromSaturday` 沿用同一套「最近的周六」锚点** ——
  // 与上海活动同一时间分布，评测结果才可比。
  {
    id: "00000000-0000-4000-8000-000000000020",
    title: "滨江羽毛球新手局",
    description: "新手友好，包场地，装备可租。打完一起吃个饭。",
    category: "SPORTS",
    tags: ["羽毛球", "新手", "周末"],
    district: "滨江",
    address: "江南大道 228 号 星光国际球馆",
    venueNotes: "配备木地板场地、淋浴更衣室；场馆旁有停车场",
    equipmentNotes:
      "需自备羽毛球拍（穿平底运动鞋）；团长统一提供尤尼克斯羽毛球（YONEX AS-05）及急救创口贴。",
    meetingFeature: "穿蓝色冲锋衣，在 3 号场门口等，手里拿一副红柄球拍",
    latitude: 30.194,
    longitude: 120.211,
    daysFromSaturday: 0,
    hour: 9,
    durationMinutes: 120,
    capacity: 8,
    enrolledCount: 5,
    feeCents: 4000,
    feeMode: "FIXED",
  },
  {
    id: "00000000-0000-4000-8000-000000000021",
    title: "滨江夜跑 5km",
    description: "沿江跑一圈，配速不限，跑完拉伸再散。",
    category: "SPORTS",
    tags: ["跑步", "夜跑", "江边"],
    district: "滨江",
    address: "江滨公园 1 号门",
    meetingFeature: "戴鸭舌帽、背黑色双肩包，在 1 号门路灯下等",
    latitude: 30.186,
    longitude: 120.201,
    daysFromSaturday: 2,
    hour: 20,
    durationMinutes: 90,
    capacity: 10,
    enrolledCount: 4,
    feeCents: 0,
    feeMode: "FREE",
  },
  {
    id: "00000000-0000-4000-8000-000000000022",
    title: "西湖边咖啡探店",
    description: "找几家西湖边的咖啡馆慢慢逛，坐下来聊一下午。",
    category: "FOOD",
    tags: ["咖啡", "探店", "西湖"],
    district: "西湖",
    address: "北山街 18 号 临湖咖啡",
    meetingFeature: "戴一顶米色渔夫帽，在店门口靠窗的位置等",
    latitude: 30.259,
    longitude: 120.148,
    daysFromSaturday: 3,
    hour: 14,
    durationMinutes: 180,
    capacity: 6,
    enrolledCount: 3,
    feeCents: 3500,
    feeMode: "AA",
  },
  {
    id: "00000000-0000-4000-8000-000000000023",
    title: "余杭径山徒步",
    description: "爬一段山看茶园，强度中等，慢慢走。",
    category: "OUTDOOR",
    tags: ["徒步", "爬山", "周末"],
    district: "余杭",
    address: "径山景区 游客中心",
    venueNotes: "山上有台阶，建议穿防滑运动鞋；山顶温差大，建议带件外套",
    equipmentNotes: "自备饮用水与登山杖；急救包由团长携带。",
    meetingFeature: "戴遮阳帽、背登山包，在游客中心售票口集合",
    latitude: 30.238,
    longitude: 119.985,
    daysFromSaturday: 4,
    hour: 8,
    durationMinutes: 240,
    capacity: 12,
    enrolledCount: 6,
    feeCents: 2000,
    feeMode: "FIXED",
  },
  {
    id: "00000000-0000-4000-8000-000000000024",
    title: "拱墅运河边桌游夜",
    description: "运河边找个位置，开几局狼人杀与UNO。",
    category: "BOARDGAME",
    tags: ["桌游", "狼人杀", "夜晚"],
    district: "拱墅",
    address: "桥西历史街区 运河边茶室",
    meetingFeature: "戴圆框眼镜、抱一个纸袋，在茶室门口等",
    latitude: 30.317,
    longitude: 120.142,
    daysFromSaturday: 5,
    hour: 19,
    durationMinutes: 180,
    capacity: 8,
    enrolledCount: 5,
    feeCents: 2500,
    feeMode: "AA",
  },
];

async function main(): Promise<void> {
  // ---- 用户
  const operatorPasswordHash = await hashPassword(ADMIN_PASSWORD);
  const operator = await prisma.user.upsert({
    where: { openid: "seed_operator" },
    // ⚠️ **要更新 roles / account / passwordHash** ——
    // 演示运营账号的这些是「配置」不是「用户资料」，改了就该立刻生效。
    // C 端控制器现在限定 `member`/`host`，没有 `member` 的账号**连 C 端都登不进**
    // （0007 的 D2）；B 端登录走 `account` + `password`（D1）。
    update: {
      roles: ["member", "operator"],
      account: ADMIN_ACCOUNT,
      passwordHash: operatorPasswordHash,
    },
    create: {
      openid: "seed_operator",
      ...seededPhone("13000000000"),
      nickname: "运营小助手",
      roles: ["member", "operator"],
      account: ADMIN_ACCOUNT,
      passwordHash: operatorPasswordHash,
      creditScore: 90,
      city: "上海",
    },
  });

  const host = await prisma.user.upsert({
    where: { openid: "seed_host" },
    update: {},
    create: {
      openid: "seed_host",
      ...seededPhone("13100000001"),
      nickname: "羽毛球搭子阿强",
      roles: ["member", "host"],
      creditScore: 82,
      city: "上海",
      preferenceTags: ["sports", "outdoor"],
    },
  });

  const member = await prisma.user.upsert({
    where: { openid: "seed_member" },
    update: {},
    create: {
      openid: "seed_member",
      ...seededPhone("13100000002"),
      nickname: "想运动的小林",
      roles: ["member"],
      creditScore: 65,
      city: "上海",
      preferenceTags: ["sports", "food"],
    },
  });

  // ---- 官方发布身份（0007c）
  //
  // ⚠️ **`update` 分支必须写全 `isOfficialHost` / `roles` / `creditScore` / `nickname`** ——
  // 0007 2.6 在这上面栽过：`update: {}` 对**已经建好的库**完全不生效，
  // 改了 seed 却看不到变化。官方身份的这几项是「配置」不是「用户资料」，改了就该立刻生效。
  const officialHostIds = new Map<OfficialIdentityKey, string>();
  for (const o of OFFICIAL_HOSTS) {
    const row = await prisma.user.upsert({
      where: { openid: o.openid },
      update: {
        nickname: o.nickname,
        roles: ["member", "host"],
        isOfficialHost: true,
        creditScore: OFFICIAL_CREDIT_SCORE,
        city: SHANGHAI.name,
        preferenceTags: [...o.preferenceTags],
      },
      create: {
        openid: o.openid,
        nickname: o.nickname,
        roles: ["member", "host"],
        isOfficialHost: true,
        creditScore: OFFICIAL_CREDIT_SCORE,
        city: SHANGHAI.name,
        preferenceTags: [...o.preferenceTags],
      },
    });
    officialHostIds.set(o.key, row.id);
  }

  /** 官方活动挂到哪个身份；没指定就用综合类的「搭子俱乐部」 */
  const officialHostIdOf = (a: SeedActivity): string => {
    const key = a.officialIdentity ?? "club";
    const id = officialHostIds.get(key);
    if (!id) {
      throw new Error(`seed 内部错误：未知的官方身份 "${key}"`);
    }
    return id;
  };

  // ---- 活动
  // 锚定到「最近的周六」+ 固定偏移 —— 让每个活动落在稳定的星期几，
  // 这样「周末」「晚上」「白天」这类时间约束的评测结果不随运行日期漂移。
  const anchor = seedAnchor(ACTIVITIES);
  for (const a of ACTIVITIES) {
    // 定时到当天的指定整点
    const scheduledAt = scheduledAtOf(anchor, a);

    const status =
      a.status ?? (a.enrolledCount >= a.capacity ? "FULL" : "OPEN");

    // 区 → 城市（0012）：**城市的唯一来源是字典**。
    // ⚠️ 顺序不能反 —— 先有区编码，才能反查它属于哪座城。
    const districtCode = districtCodeOf(a.district);
    const cityCode = cityCodeOfDistrict(districtCode) ?? SHANGHAI.code;

    const content = {
      // 官方活动挂**官方身份**，其余挂普通宿主阿强。
      // ⚠️ 原来这里是无条件的 `host.id` —— 于是那条官方种子局的 host 是普通用户
      // 「羽毛球搭子阿强」（credit 82），C 端却给他挂了官方认证徽章。
      // 库里他和别人没有任何区别，徽章纯凭 `isOfficial` 一个布尔值发放。
      hostId: a.isOfficial ? officialHostIdOf(a) : host.id,
      title: a.title,
      description: a.description,
      category: a.category,
      tags: a.tags,
      // 行政区划编码（GB/T 2260）—— 结构过滤与排序用。
      // 中文名列保留原样，展示与 AI 理由文案用中文名。
      //
      // ⚠️ **城市由「区」反查**（0012）—— 不再逐条写死 `SHANGHAI.name`：
      // 写死的话，加杭州就得复制一份常量（还是写死）或手写城市（下一个写死）。
      // **区 → 城市**的反查让「城市归属」只有字典这一个定义处。
      // ⚠️ 别名区也对：上海的「临港」是浦东的别名（`310115`），
      // 按**编码**反查得到上海（`310000`）—— 没有别名歧义。
      city: divisionByCode(cityCode)?.name ?? SHANGHAI.name,
      district: a.district,
      cityCode,
      districtCode,
      address: a.address,
      venueNotes: a.venueNotes ?? null,
      equipmentNotes: a.equipmentNotes ?? null,
      meetingFeature: a.meetingFeature ?? null,
      latitude: a.latitude,
      longitude: a.longitude,
      scheduledAt,
      durationMinutes: a.durationMinutes,
      // 结束时刻 = 开始时间 + 时长。
      // **时刻落库、状态不落库** —— 「进行中 / 已结束」是读取时按当前时间算出来的。
      endsAt: new Date(scheduledAt.getTime() + a.durationMinutes * 60_000),
      capacity: a.capacity,
      enrolledCount: a.enrolledCount,
      feeCents: a.feeCents,
      feeMode: a.feeMode,
      isOfficial: a.isOfficial ?? false,
      status,
    };

    // update 写入全部内容字段 —— 只更新易变字段（时间/人数）会让旧版种子数据
    // 的标题、类别、标签残留下来，造成「库里的数据与 seed 文件不一致」。
    //
    // ⚠️⚠️ **这批活动一条都没有 hostContactPhone —— 那是故意的，别「顺手修好」**：
    // ① seed 走 `prisma.activity.upsert` **直写库**，不经过 `CreateActivitySchema`
    //    也不经过 API 的 DTO ⇒ 0013 把那两项收紧成必填，**seed 照样跑得通**，
    //    不需要任何豁免；
    // ② 这 27 条活动就是「**历史活动没有联系方式**」的**活样本** ——
    //    报名成功页那条「当前无法通过平台联系团长」的兼容路径靠它们守着
    //    （c04 的「团长没填联系方式 → 说明无法联系」e2e + 读模型兼容）。
    //    给它们编一个手机号 = 伪造用户从没填过的联系方式，也毁掉了兼容性的验证前提。
    await prisma.activity.upsert({
      where: { id: a.id },
      update: content,
      create: { id: a.id, ...content },
    });
  }

  /**
   * ⚠️ **守卫 —— 不是注释，是真的会抛**：
   * 广场列表按 `endsAt > now` 过滤（后端 repository + 前端 `isListableActivity`），
   * 所以「已结束」的活动**当天就查不到**。seed 的 `daysFromSaturday: 0`
   * 那批（今早 09:00 / 14:00）在「今天正好是周六」时会当场过期 →
   * 官方种子活动从广场消失、e2e 的列表断言集体失败。
   * → 断言「除显式标记 COMPLETED 的边界样本外，所有活动都在未来」，
   *   不满足就**直接抛错**，别让人从"列表空了"倒推回这里。
   */
  const expired = ACTIVITIES.filter(
    (a) =>
      a.status !== "COMPLETED" && endsAtOf(anchor, a).getTime() <= Date.now(),
  );
  if (expired.length > 0) {
    throw new Error(
      `seed 守卫：有 ${expired.length} 个活动已结束（广场列表按 endsAt > now 过滤，查询不到）：` +
        expired
          .map((a) => `${a.title}(${endsAtOf(anchor, a).toISOString()})`)
          .join("、"),
    );
  }

  /**
   * ⚠️ **守卫 2 —— 不是注释，是真的会抛**（0007c）：
   * 每条官方活动的 host 必须是**登记过的官方身份**。
   *
   * 为什么要这条守卫：本轮之前，那条官方种子局的 host 是普通用户「阿强」——
   * C 端给他挂了官方认证徽章，而库里他和任何人没有区别。这个状态**存在了很久都没人发现**，
   * 因为它不报错、不崩溃，只是数据在说谎。
   *
   * 文档里写「官方活动要挂官方身份」三个月后没人记得；seed 一跑就抛，忘不了。
   * （依据既有约定：规则要落成机械守卫，不只写进文档。）
   */
  const officialRows = await prisma.activity.findMany({
    where: { isOfficial: true },
    select: {
      id: true,
      title: true,
      host: { select: { nickname: true, isOfficialHost: true } },
    },
  });
  const misHosted = officialRows.filter((r) => !r.host.isOfficialHost);
  if (misHosted.length > 0) {
    throw new Error(
      `seed 守卫：有 ${misHosted.length} 个官方活动的 host 不是登记的官方身份` +
        `（C 端会给一个普通账号挂官方认证徽章）：` +
        misHosted
          .map((r) => `${r.title} → host「${r.host.nickname}」(${r.id})`)
          .join("、"),
    );
  }

  // ---- 敏感词
  await prisma.sensitiveWord.upsert({
    where: { word: "加微信" },
    update: {},
    create: { word: "加微信", category: "TRAFFIC" },
  });

  const byCategory = new Map<string, number>();
  for (const a of ACTIVITIES) {
    byCategory.set(a.category, (byCategory.get(a.category) ?? 0) + 1);
  }

  console.log(
    `seed 完成：${ACTIVITIES.length} 个活动（${[...byCategory]
      .map(([c, n]) => `${c}:${n}`)
      .join(" ")}），${3 + OFFICIAL_HOSTS.length} 个用户（含 ${
      OFFICIAL_HOSTS.length
    } 个官方发布身份），1 条敏感词`,
  );
  console.log(
    `边界样本：已满员 ${ACTIVITIES.filter((a) => a.status === "FULL").length} 个、` +
      `已结束 ${ACTIVITIES.filter((a) => a.status === "COMPLETED").length} 个、` +
      `官方 ${ACTIVITIES.filter((a) => a.isOfficial).length} 个`,
  );
  console.log(
    `宿主：${host.nickname}    运营：${operator.nickname}    成员：${member.nickname}`,
  );
  console.log(
    `官方发布身份（B 端发官方局时只能选这几个，信用分统一 ${OFFICIAL_CREDIT_SCORE}）：` +
      OFFICIAL_HOSTS.map((o) => o.nickname).join(" / "),
  );
  console.log(
    `B 端登录：${ADMIN_ACCOUNT} / ${ADMIN_PASSWORD}` +
      `（开发演示凭证，与 B 端设计稿一致 —— 生产环境务必改掉）`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => void prisma.$disconnect());
