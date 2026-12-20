import { z } from "zod";
import { PhoneSchema } from "./common";

/** 活动（局）类别。 */
export const ActivityCategory = [
  "sports",
  "food",
  "outdoor",
  "culture",
  "boardgame",
  "study",
  "other",
] as const;
export type ActivityCategory = (typeof ActivityCategory)[number];

/** 活动状态。 */
export const ActivityStatus = [
  "draft",
  "open",
  "full",
  "ongoing",
  "completed",
  "cancelled",
  "offline",
] as const;
export type ActivityStatus = (typeof ActivityStatus)[number];

/** 费用模式。 */
export const FeeMode = ["free", "aa", "fixed"] as const;
export type FeeMode = (typeof FeeMode)[number];

/**
 * 招募人数下限 —— **平台成局门槛**。
 *
 * 平台口径：报名满 3 人才记为「成局」（B 端看板「成局率 (≥3人)」用的就是
 * `enrolledCount >= 3`）。所以 `capacity < 3` 的局**在数学上永远不可能成局**，
 * 让它被创建出来就是给运营和用户挖坑 —— 写侧（创建 / AI 文案入参）一律按这个
 * 下限拦，前后端共用这一个常量，不许各端各写一个 3。
 *
 * ⚠️ 读模型（`ActivitySchema` / `EnrollmentQuotaSchema`）**不**收紧到这个值：
 * 库里存在门槛生效前写入的 `capacity = 2` 存量行，读侧收紧等于宣称「库里没有这种
 * 数据」——契约与事实不符，将来解析存量行就会炸。下限由写侧强制。
 */
export const MinActivityCapacity = 3 as const;

/** 活动（局）。 */
export const ActivitySchema = z.object({
  id: z.string().uuid(),
  hostId: z.string().uuid(),
  hostNickname: z.string().min(1).max(50),
  /** 团长的头像 —— 没有上传过就是 null（前端退回首字徽章） */
  hostAvatarUrl: z.string().url().nullable().default(null),
  hostCreditScore: z.number().min(0).max(100),
  /**
   * 团长的评价均分（保留一位小数）—— **无评价时为 `null`**。
   *
   * `null` 与 `0` 不是一回事：`0` 是真实存在的均分（全是 1 星），
   * `null` 才是「暂无评价」，前端据此显示「暂无评价」而不是「0 分」。
   */
  hostRatingAverage: z.number().min(0).max(5).nullable().default(null),
  /** 团长的评价条数（不含「未到场」标记） */
  hostRatingCount: z.number().int().min(0).default(0),
  /** 官方种子活动：冷启动期由 B 端发布 */
  isOfficial: z.boolean().default(false),
  title: z.string().min(1).max(60),
  coverUrl: z.string().url().nullable().default(null),
  description: z.string().max(2000).default(""),
  category: z.enum(ActivityCategory),
  tags: z.array(z.string()).default([]),
  city: z.string().max(50),
  district: z.string().max(50).nullable().default(null),
  /**
   * 行政区划代码（GB/T 2260）—— 结构过滤与排序用。
   * 中文名保留给展示与 AI 理由文案，编码用于「同城/同区」的可靠比对。
   */
  cityCode: z.string().max(12).nullable().default(null),
  districtCode: z.string().max(12).nullable().default(null),
  address: z.string().max(200).nullable().default(null),
  /**
   * 场地设施说明（团长写）—— 详情页地点行下方的副标题。
   *
   * 例：「配备中央空调、淋浴更衣室及地下停车场」。
   * **没写就是 null** —— 页面不显示那一行，**不编**。
   */
  venueNotes: z.string().max(200).nullable().default(null),
  /**
   * 装备清单（团长写）—— 详情页「装备自备与提供清单」区块。
   *
   * 例：「需自备羽毛球拍（穿平底运动鞋）；局长统一提供尤尼克斯羽毛球及急救创口贴。」
   * **没写就是 null** —— 页面不渲染那个区块，**不编**。
   */
  equipmentNotes: z.string().max(200).nullable().default(null),
  /**
   * 集合特征（团长写）—— 线下相认的依据。
   *
   * 例：「穿蓝色冲锋衣，3 号场门口」。
   * **没写就是 null** —— 页面显示占位说明，**不编**。
   *
   * ⚠️ **它不是「暗号」**：暗号由平台随机分配、只有本人可见，团长手里
   * 一份都没有，因此从来没能起过「线下相认」的作用。集合特征由**团长自己写**
   * —— 双方持有同一句，才能真的互相核对。
   */
  meetingFeature: z.string().max(200).nullable().default(null),
  latitude: z.number().min(-90).max(90).nullable().default(null),
  longitude: z.number().min(-180).max(180).nullable().default(null),
  /** 开始时间 ISO8601 */
  scheduledAt: z.string(),
  durationMinutes: z.number().int().min(15).max(1440).default(120),
  /** 读模型下限是 2 不是 3 —— 见 `MinActivityCapacity`（存量行仍要能解析） */
  capacity: z.number().int().min(2).max(500),
  enrolledCount: z.number().int().min(0).default(0),
  feeMode: z.enum(FeeMode).default("free"),
  feeCents: z.number().int().min(0).nullable().default(null),
  status: z.enum(ActivityStatus).default("open"),
  /** AI 生成的摘要文案 */
  aiSummary: z.string().max(500).nullable().default(null),
  createdAt: z.string(),
});
export type Activity = z.infer<typeof ActivitySchema>;

/** 广场列表查询。 */
export const ActivityQuerySchema = z.object({
  category: z.enum(ActivityCategory).optional(),
  city: z.string().max(50).optional(),
  /** 开始日期（YYYY-MM-DD） */
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  keyword: z.string().max(50).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  radiusM: z.number().int().min(100).max(50_000).default(10_000),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});
export type ActivityQuery = z.infer<typeof ActivityQuerySchema>;

export const ActivityListSchema = z.object({
  items: z.array(ActivitySchema),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  total: z.number().int().min(0).optional(),
});
export type ActivityList = z.infer<typeof ActivityListSchema>;

/** 封面图允许的内容类型 —— 跨端唯一事实源。 */
export const CoverContentType = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
export type CoverContentType = (typeof CoverContentType)[number];

/**
 * 封面图体积上限（字节）—— 5 MiB。跨端唯一事实源。
 *
 * 用 `as const` 把类型钉成字面量：后端可以靠 `typeof CoverUploadMaxBytes`
 * 做**编译期**的一致性断言（shared 改值 → 后端编译不过），不必在运行时 import shared。
 */
export const CoverUploadMaxBytes = 5_242_880 as const;

/**
 * 请求封面图上传地址。
 *
 * 客户端把 `fileName` / `contentType` / `size` 一并报上来，
 * 后端据此校验限制，并把 `contentType` 签进预签名 URL ——
 * 预签名本身限制不了文件大小，只能在签发前拦。
 */
export const CoverUploadUrlRequestSchema = z.object({
  /** 原始文件名 —— 只用于取扩展名，不参与对象 key 的拼接（防路径穿越） */
  fileName: z.string().min(1).max(255),
  contentType: z.enum(CoverContentType),
  /** 文件大小（字节） */
  size: z.number().int().positive().max(CoverUploadMaxBytes),
});
export type CoverUploadUrlRequest = z.infer<typeof CoverUploadUrlRequestSchema>;

/** 封面图上传地址。 */
export const CoverUploadUrlResponseSchema = z.object({
  /** 预签名 PUT 地址 —— 客户端把文件直传到这里，文件不经过业务后端 */
  uploadUrl: z.string().url(),
  /** 对象存储中的对象标识 —— 发局时回传它 */
  coverKey: z.string().min(1).max(300),
  /** 该对象的可访问地址 —— 由后端派生，客户端不得自行指定 */
  coverUrl: z.string().url(),
  /** 上传地址有效期（秒） */
  expiresIn: z.number().int().positive(),
});
export type CoverUploadUrlResponse = z.infer<
  typeof CoverUploadUrlResponseSchema
>;

/**
 * AI 帮写活动文案的请求。
 *
 * **`description` 是必填语义上的「用户已写的内容」**：
 * AI 服务不可用时，服务端要**原样回显**用户填的标题与描述（规格要求
 * 「AI 不可用时保留用户输入」），不回显就没有「保留」可言。
 */
export const CopywritingRequestSchema = z.object({
  /** 用户已填的标题 —— 帮写失败时原样返回 */
  title: z.string().min(1).max(60),
  /** 用户已填的描述 —— 帮写失败时原样返回 */
  description: z.string().max(2000).default(""),
  category: z.enum(ActivityCategory).default("other"),
  city: z.string().max(50).default(""),
  /** 开始时间 ISO8601 */
  scheduledAt: z.string().default(""),
  /** 与发局同口径：低于成局门槛的人数不进 AI 入参（见 `MinActivityCapacity`） */
  capacity: z.number().int().min(MinActivityCapacity).max(500).default(10),
  feeMode: z.enum(FeeMode).default("free"),
  feeCents: z.number().int().min(0).nullable().default(null),
});
export type CopywritingRequest = z.infer<typeof CopywritingRequestSchema>;

/**
 * AI 帮写活动文案的响应。
 *
 * `engine` 表达**这份文案是谁写的**：
 * - `"ai"` —— 模型生成的；
 * - `"fallback"` —— 帮写失败，返回的是**用户自己的输入**（不是编造的文案）。
 *
 * `degraded` 为 true 时前端应当提示「生成失败」，而不是把内容当成生成结果。
 */
export const CopywritingResponseSchema = z.object({
  title: z.string().min(1).max(60),
  description: z.string().max(2000),
  tags: z.array(z.string().max(20)).max(10).default([]),
  engine: z.enum(["ai", "fallback"]).default("ai"),
  /** 是否走了降级路径（帮写失败，保留了用户输入） */
  degraded: z.boolean().default(false),
});
export type CopywritingResponse = z.infer<typeof CopywritingResponseSchema>;

/** 发局请求。 */
export const CreateActivitySchema = z.object({
  title: z.string().min(1).max(60),
  /**
   * 封面图的对象标识（对象存储 key）—— 空表示无封面图。
   *
   * **刻意不接受外链地址**：客户端提交 `coverUrl` 就能塞任意外链（别人的图、
   * 甚至内网地址），后端无从判断它是不是平台托管的。改成提交对象 key 之后，
   * 「这张封面图是不是我们的」变成一个可校验的事实。
   * key 的**具体格式由后端校验**（后端是唯一签发方），这里只约束它是字符串。
   */
  coverKey: z.string().max(300).nullable().default(null),
  description: z.string().max(2000).default(""),
  category: z.enum(ActivityCategory),
  tags: z.array(z.string().max(20)).max(10).default([]),
  city: z.string().min(1).max(50),
  /**
   * 活动区域（**必填**）—— 区名（如「浦东」）。
   *
   * ⚠️ **只传区名，不传区编码** —— 区编码由后端在**所选城市内**反查补齐
   *（districtCodeOfInCity，0012 引入的唯一解析入口）。
   * ⚠️ **区名会重名**：上海有「浦东滨江」「徐汇滨江」（地名），
   * 杭州有行政区「滨江」⇒ 必须在**城市内**解析，否则会把本城活动错记到别的城。
   */
  district: z.string().min(1).max(50),
  address: z.string().max(200).nullable().default(null),
  /** 场地设施说明（可省略）—— 详情页地点行下方的副标题 */
  venueNotes: z.string().max(200).nullable().default(null),
  /** 装备清单（可省略）—— 详情页「装备自备与提供清单」区块 */
  equipmentNotes: z.string().max(200).nullable().default(null),
  /** 集合特征（可省略）—— 团长自填的线下相认依据 */
  meetingFeature: z.string().max(200).nullable().default(null),
  /**
   * 团长自填的手机号（**必填**）—— 该活动的联系方式。
   *
   * ⚠️ **它不进合规规则层**：规则层里有手机号形态的检测规则，
   * 团长手机号若也过那一层，**每个合法号码都会被当成引流拒掉**。
   * 它有自己的字段与自己的格式校验（`PhoneSchema`）。
   *
   * ⚠️ **只有该活动的报名者能看到它** —— 读取走独立端点
   * （`GET /activities/{id}/host-contact`），**不能**放进 `ActivitySchema`
   * （详情接口对所有登录用户开放）。
   */
  hostContactPhone: PhoneSchema,
  /**
   * 经纬度。
   *
   * ⚠️ **本期可省略**：PRD §4.1 定本期地理粒度只到**行政区划**、
   * 不提供公里级距离；而当前**没有任何查询读这两个坐标**
   * （检索走 BM25 + 区划/地址文本匹配）→ 强制前端必填等于逼它编数据。
   */
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  scheduledAt: z.string(),
  durationMinutes: z.number().int().min(15).max(1440).default(120),
  /** 写侧下限 = 平台成局门槛（B/C 端共用，见 `MinActivityCapacity`） */
  capacity: z.number().int().min(MinActivityCapacity).max(500),
  feeMode: z.enum(FeeMode).default("free"),
  feeCents: z.number().int().min(0).nullable().default(null),
});
export type CreateActivity = z.infer<typeof CreateActivitySchema>;

/**
 * 官方发布身份（0007c）。
 *
 * 「官方身份」**必须是一个真实账号** —— 活动的 `hostId` 是指向用户的外键，
 * 而 `ActivitySchema` 要回传 `hostNickname` / `hostAvatarUrl` / `hostCreditScore` /
 * `hostRatingAverage` / `hostRatingCount`，这些全部从那一行读出来。
 * 所以「官方」不能是配置里的一个字符串，只能是库里被登记过的账号。
 *
 * ⚠️ **刻意不放设计稿身份卡上那句副文案**（「综合类 / 破冰组队」「羽球/飞盘/滨江跑」）——
 * 契约里没有它。为一个装饰性字段开第二个事实源不值得，界面只显示这里有的四项。
 */
export const OfficialHostSchema = z.object({
  id: z.string().uuid(),
  nickname: z.string().min(1).max(50),
  /** 官方身份的头像 —— 没上传过就是 null（前端退回首字徽章） */
  avatarUrl: z.string().url().nullable().default(null),
  /** 信用分（展示用）—— 冷启动排序里官方身份之间的次序由它决定 */
  creditScore: z.number().int().min(0).max(100),
  /**
   * 该身份**曾上线**的官方局数量（草稿不计，0007c 验收补）。
   * B04 身份卡的副标题用它做区分 —— 契约里本来没有任何描述性字段
   * （设计稿那句「综合类 / 破冰组队」不造假），活跃度是库里数得出来的真话。
   */
  publishedOfficialCount: z.number().int().min(0),
});
export type OfficialHost = z.infer<typeof OfficialHostSchema>;

export const OfficialHostListSchema = z.object({
  items: z.array(OfficialHostSchema),
});
export type OfficialHostList = z.infer<typeof OfficialHostListSchema>;

/**
 * 官方发布时可选的活动状态 —— 只有「草稿」与「直接上线」两种。
 *
 * ⚠️ 不是 `ActivityStatus` 的子集复用，而是**单独钉死这两个值**：
 * 运营不该能把活动直接发成 `cancelled` / `offline` / `completed`。
 */
export const OfficialPublishStatus = ["draft", "open"] as const;
export type OfficialPublishStatus = (typeof OfficialPublishStatus)[number];

/**
 * B 端发布官方活动的请求。
 *
 * = C 端发局的全部字段 **+ `hostId` + `status`**。
 *
 * ⚠️ **刻意不含 `isOfficial`** —— 这个端点只发官方局，标记由服务端强制写入。
 * 接受调用方传 `isOfficial` 等于开一个「运营可以发一条非官方局」的口子，
 * 而这个端点的权限模型（`@Roles("operator","admin")`）是按「官方」设计的。
 *
 * ⚠️ **`hostId` 是运营在表单里选的官方身份，不是调用者本人** ——
 * 写成「运营自己当 host」的话，C 端展示的就是运营账号的昵称与信用分。
 */
export const AdminCreateActivitySchema = CreateActivitySchema.extend({
  /** 发布身份 —— 必须是平台登记的官方身份（否则 422 `HOST_NOT_OFFICIAL`） */
  hostId: z.string().uuid(),
  /** 存草稿还是直接上线；默认直接上线 */
  status: z.enum(OfficialPublishStatus).default("open"),
});
export type AdminCreateActivity = z.infer<typeof AdminCreateActivitySchema>;

/**
 * 官方种子池的统计 —— **只有这两项**。
 *
 * ⚠️ 设计稿 B04 右栏还画了「平均满员耗时 4.2h / 提速 34%」「带动真实新用户 68 人 /
 * 占新增 52%」「成局转化健康度 88% / 履约报到率 98.2%」，**一个都不进契约**：
 * - 满员耗时 → 库里只有 `enrolledCount` 的当前值，**没有满员时刻**（无变更历史）
 * - 带动新用户 → **没有注册来源归因链路**
 * - 健康度 / 目标值 → **没有目标值配置，也没有健康度定义**
 * - 履约报到率 → 技术上能从 `ATTENDED` 算，但只限官方局样本时分母是个位数，是噪音
 *
 * 契约里不存在的字段，前端就没有「必须编一个数字填上去」的压力。
 * 这是既有红线的正向用法：**设计稿与契约冲突 → 不显示、不编数字**。
 */
export const OfficialActivityStatsSchema = z.object({
  /** 进行中的官方局：`isOfficial` 且可报名、且尚未结束 */
  ongoingOfficial: z.number().int().min(0),
  /** 今日新增官方局（日界固定东八区，与 B 端看板同一口径） */
  todayNewOfficial: z.number().int().min(0),
  /**
   * 草稿态官方局（0007c 补）—— B04 大盘第三格。
   * 稿上这一格是「带动真实新用户」（没有归因链路，不画），
   * 换成这个**库里数得出来**的量：存了还没上线的官方局。
   */
  draftOfficial: z.number().int().min(0),
  /**
   * 已满员且仍在进行中的官方局（0007c 补）—— B04 环形图用
   * `fullOfficial ÷ ongoingOfficial` 画**真实满员率**，
   * 替代稿上那个没有定义的「成局转化健康度 88%」。
   */
  fullOfficial: z.number().int().min(0),
});
export type OfficialActivityStats = z.infer<typeof OfficialActivityStatsSchema>;
