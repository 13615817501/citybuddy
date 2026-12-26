/**
 * ⚠️ 生成文件 —— 请勿手工编辑。
 * 由 `pnpm codegen` 依据 openapi.json 生成。
 *
 * 类型名 = OpenAPI 的 schema 名（即后端 DTO 的类名），
 * 字段名与类型都以 DTO 为准 —— 后端改了 DTO，这里重跑一次就同步。
 */

export interface ActivityDto {
  /**
   * 活动 ID
   */
  id: string;
  /**
   * 发起人 ID
   */
  hostId: string;
  /**
   * 发起人昵称
   */
  hostNickname: string;
  /**
   * 发起人头像 —— 没有上传过就是 null
   */
  hostAvatarUrl: string | null;
  /**
   * 发起人信用分（0–100）
   */
  hostCreditScore: number;
  /**
   * 发起人的评价均分（保留一位小数）；无评价时为 null（前端显示「暂无评价」）
   */
  hostRatingAverage: number | null;
  /**
   * 发起人的评价条数（不含「未到场」标记）
   */
  hostRatingCount: number;
  /**
   * 是否为官方种子活动（冷启动期优先推荐）
   */
  isOfficial: boolean;
  /**
   * 活动标题
   */
  title: string;
  /**
   * 封面图地址
   */
  coverUrl: string | null;
  /**
   * 活动详情
   */
  description: string;
  /**
   * 活动类别
   */
  category:
    "sports" | "food" | "outdoor" | "culture" | "boardgame" | "study" | "other";
  /**
   * 活动标签
   */
  tags: string[];
  /**
   * 所在城市（中文名）
   */
  city: string;
  /**
   * 所在区域（中文名）
   */
  district: string | null;
  /**
   * 行政区划代码（GB/T 2260）—— 结构过滤与排序用；中文名保留给展示
   */
  cityCode: string | null;
  /**
   * 行政区划代码（GB/T 2260）—— 结构过滤与排序用；中文名保留给展示
   */
  districtCode: string | null;
  /**
   * 详细地址
   */
  address: string | null;
  /**
   * 场地设施说明（团长写）—— 详情页地点行下方的副标题；没写就是 null
   */
  venueNotes: string | null;
  /**
   * 装备清单（团长写）—— 详情页「装备自备与提供清单」区块；没写就是 null
   */
  equipmentNotes: string | null;
  /**
   * 集合特征（团长写）—— 线下相认的依据；没写就是 null（页面显示占位说明，不编）
   */
  meetingFeature: string | null;
  /**
   * 纬度；本期可为空（地理粒度只到行政区划，不提供公里级距离）
   */
  latitude: number | null;
  /**
   * 经度；本期可为空（地理粒度只到行政区划，不提供公里级距离）
   */
  longitude: number | null;
  /**
   * 开始时间（ISO8601）
   */
  scheduledAt: string;
  /**
   * 时长（分钟）
   */
  durationMinutes: number;
  /**
   * 名额上限
   */
  capacity: number;
  /**
   * 已报名人数
   */
  enrolledCount: number;
  /**
   * 费用模式
   */
  feeMode: "free" | "aa" | "fixed";
  /**
   * 费用（分）；AA 模式为人均
   */
  feeCents: number | null;
  /**
   * 活动状态
   */
  status:
    | "draft"
    | "open"
    | "full"
    | "ongoing"
    | "completed"
    | "cancelled"
    | "offline";
  /**
   * AI 生成的摘要文案
   */
  aiSummary: string | null;
  /**
   * 创建时间（ISO8601）
   */
  createdAt: string;
}

export interface ActivityListDto {
  /**
   * 活动列表
   */
  items: ActivityDto[];
  /**
   * 当前页码
   */
  page: number;
  /**
   * 每页条数
   */
  pageSize: number;
  /**
   * 总条数
   */
  total: number;
}

export interface ActivityParticipantDto {
  /**
   * 报名人 ID
   */
  userId: string;
  /**
   * 报名人昵称
   */
  userNickname: string;
  /**
   * 报名人头像 —— 没有上传过就是 null
   */
  userAvatarUrl: string | null;
  /**
   * 报名人的有效信用分（0–100）
   */
  creditScore: number;
  /**
   * 报名人的偏好细分标签（界面显示成「信用94 · 新手友好」那一类）
   */
  preferenceSubTags: string[];
  /**
   * 报名状态
   */
  status: "pending" | "confirmed" | "cancelled" | "attended";
  /**
   * 报名时间（ISO8601）
   */
  createdAt: string;
}

export interface AdjustCreditScoreDto {
  /**
   * 调整后的信用分（**绝对值**，0–100）；不是增量
   */
  score: number;
  /**
   * 调整原因（必填，会进信用分变动历史）
   */
  reason: string;
  /**
   * 人工纠偏的有效期天数（默认 30 天）；过期后自动回归自动算分
   */
  expiresInDays?: number;
}

export interface AdminActivityDto {
  /**
   * 活动 ID
   */
  id: string;
  /**
   * 活动标题
   */
  title: string;
  /**
   * 封面图地址；没上传过就是 null
   */
  coverUrl: string | null;
  /**
   * 活动类别（库里的枚举大写）
   */
  category: string;
  /**
   * 活动状态
   */
  status: string;
  /**
   * 开始时刻（ISO 8601）
   */
  scheduledAt: string;
  /**
   * 招募人数
   */
  capacity: number;
  /**
   * 已报名人数
   */
  enrolledCount: number;
  /**
   * 费用模式：FREE / AA / FIXED
   */
  feeMode: string;
  /**
   * 人均费用（分）；免费或未填为 null
   */
  feeCents: number | null;
  /**
   * 强制下架原因；没被下架为 null
   */
  offlineReason: string | null;
  /**
   * 创建时刻（ISO 8601）
   */
  createdAt: string;
  /**
   * 城市；活动没填为 null
   */
  city: string | null;
  /**
   * 区域；活动没填为 null
   */
  district: string | null;
  /**
   * 详细地址；活动没填为 null
   */
  address: string | null;
  /**
   * 是否官方活动（0007c）
   */
  isOfficial: boolean;
  host: {
    id: string;
    nickname: string;
    creditScore: number;
    avatarUrl: string | null;
    isOfficialHost: boolean;
  };
}

export interface AdminActivityPageDto {
  /**
   * 当前页的活动
   */
  list: AdminActivityDto[];
  /**
   * **过滤后**的总条数（不是全表条数）
   */
  total: number;
}

export interface AdminCategoryDistributionItemDto {
  /**
   * 活动品类（枚举名）
   */
  category: string;
  /**
   * 该品类的活动数量（各项之和 = 活动总数）
   */
  count: number;
}

export interface AdminCreateActivityDto {
  /**
   * 活动主题（1–60 字）；只含空白字符视为未填
   */
  title: string;
  /**
   * 封面图的对象标识（对象存储 key，由上传地址接口取得）—— 不是可访问地址
   */
  coverKey?: string;
  /**
   * 活动描述（最长 2000 字）—— 会参与发布前的文本合规检测
   */
  description?: string;
  /**
   * 活动分类
   */
  category:
    "sports" | "food" | "outdoor" | "culture" | "boardgame" | "study" | "other";
  /**
   * 活动标签（最多 10 个，每个最长 20 字）—— 也是初始检索词的来源
   */
  tags?: string[];
  /**
   * 城市名（中文）—— 行政区划编码由后端在 Repository 边界补齐
   */
  city: string;
  /**
   * 区/县名（中文，**必填**）—— 会归一成字典里的短名（「浦东新区」→「浦东」）再落库；必须属于所选城市（后端在**城市内**反查区编码，解析不出即拒绝发布）
   */
  district: string;
  /**
   * 详细地址（可省略，最长 200 字）
   */
  address?: string;
  /**
   * 场地设施说明（详情页地点行下方的副标题）
   */
  venueNotes?: string;
  /**
   * 装备清单（详情页「装备自备与提供清单」区块）
   */
  equipmentNotes?: string;
  /**
   * 集合特征（团长自填的线下相认依据，例：「穿蓝色冲锋衣，3 号场门口」）
   */
  meetingFeature?: string;
  /**
   * 团长自填的手机号（该活动的联系方式，**必填**）—— 不进合规规则层
   */
  hostContactPhone: string;
  /**
   * 纬度（可省略）—— 本期地理粒度只到行政区划，且当前没有查询读它，所以不强制
   */
  latitude?: number;
  /**
   * 经度（可省略）—— 同 `latitude`，不强制、不参与检索
   */
  longitude?: number;
  /**
   * 活动开始时间（ISO8601）；必须晚于当前时间
   */
  scheduledAt: string;
  /**
   * 活动时长（分钟，15–1440）；结束时刻由后端按「开始时间 + 时长」算出并落库
   */
  durationMinutes?: number;
  /**
   * 招募人数上限（3–500）—— 平台成局门槛是 3 人，低于门槛的局永远成不了局
   */
  capacity: number;
  /**
   * 费用模式：免费 / AA 均摊 / 固定费用。⚠️ 仅作展示与分摊参考，MVP 不做在线支付
   */
  feeMode?: "free" | "aa" | "fixed";
  /**
   * 费用（分）；AA 模式为人均
   */
  feeCents?: number;
  /**
   * 发布身份 —— 必须是平台登记的官方身份（`GET /admin/official-hosts` 里的那些），否则 422 HOST_NOT_OFFICIAL
   */
  hostId: string;
  /**
   * 存草稿还是直接上线；缺省为直接上线
   */
  status?: "draft" | "open";
}

export interface AdminCreditAdjustmentDto {
  /**
   * 纠偏记录 ID
   */
  id: string;
  /**
   * 调整时间（ISO 8601）
   */
  createdAt: string;
  /**
   * 调整后的**绝对值**信用分（不是增量）
   */
  score: number;
  /**
   * 调整前的信用分；没有对应的变动记录时为 null
   */
  scoreBefore: number | null;
  /**
   * 调整后的信用分（人工纠偏是**绝对值**，所以与 score 相同 —— 留着是为了跟「变动前 / 变动后」的语义对齐）
   */
  scoreAfter: number;
  /**
   * 调整原因（必填，进审计）
   */
  reason: string;
  /**
   * 有效期截止时间（ISO 8601）
   */
  expiresAt: string;
  /**
   * 撤销时间；未撤销为 null
   */
  revokedAt: string | null;
  /**
   * 现在是否仍在有效期内
   */
  effective: boolean;
  /**
   * ACTIVE（生效中）/ EXPIRED（**已过期，已回归系统自动算分**）/ REVOKED（已撤销）
   */
  status: "ACTIVE" | "EXPIRED" | "REVOKED";
  /**
   * 操作人
   */
  operator: AdminCreditAdjustmentOperatorDto;
}

export interface AdminCreditAdjustmentOperatorDto {
  /**
   * 运营账号 ID
   */
  id: string;
  /**
   * 运营昵称
   */
  nickname: string;
}

export interface AdminDashboardDto {
  /**
   * 当日有匹配行为的用户数
   */
  dau: number;
  /**
   * 昨日同期用户数（环比用）
   */
  dauYesterday: number;
  /**
   * 今日发布活动数
   */
  publishedToday: number;
  /**
   * 本周发布活动数
   */
  publishedThisWeek: number;
  /**
   * 成局率（报名 ≥3 人的活动占比，%）
   */
  formedRate: number;
  /**
   * 官方种子局数（本周）
   */
  officialSeedCount: number;
  /**
   * AI 匹配成功率（%）
   */
  aiMatchSuccessRate: number;
  /**
   * AI 降级率（%）
   */
  aiDegradeRate: number;
  /**
   * 平均延迟（毫秒）
   */
  avgLatencyMs: number;
  /**
   * 待处理举报数
   */
  pendingReports: number;
  /**
   * 今日信用纠偏单数
   */
  creditAdjustments: number;
  /**
   * 近 30 天按日趋势（**恒 30 项**，含当日；无数据的日期计 0，不缺项）
   */
  trend: AdminTrendPointDto[];
  /**
   * 活动按品类的数量分布（各品类数量之和 = 活动总数）
   */
  categoryDistribution: AdminCategoryDistributionItemDto[];
}

export interface AdminLoginDto {
  /**
   * 运营账号（email 形态）
   */
  account: string;
  /**
   * 登录密码
   */
  password: string;
}

export interface AdminLoginResponseDto {
  /**
   * 访问令牌（放在 Authorization 头里）
   */
  accessToken: string;
  /**
   * 刷新令牌
   */
  refreshToken: string;
  /**
   * 访问令牌有效期（秒）
   */
  expiresIn: number;
  /**
   * 账号信息
   */
  user: AdminUserDto;
}

export interface AdminTrendPointDto {
  /**
   * 东八区日历日（YYYY-MM-DD）
   */
  date: string;
  /**
   * 当天有匹配行为的用户数（匿名匹配不算一个人，与 DAU 同口径）
   */
  matchUsers: number;
  /**
   * 当天新发布的活动数
   */
  publishedActivities: number;
}

export interface AdminUserDetailDto {
  /**
   * 用户 ID
   */
  id: string;
  /**
   * 昵称
   */
  nickname: string;
  /**
   * **掩码后**的手机号（138****8000）；没有手机号（微信登录）是 `-`
   */
  phone: string;
  /**
   * 账号状态（ACTIVE / BANNED）
   */
  status: string;
  /**
   * 注册时间（ISO 8601）
   */
  createdAt: string;
  /**
   * **有效**信用分（人工纠偏有效期内是调整值）
   */
  creditScore: number;
  /**
   * 系统自动算出的信用分（纠偏失效后回归的就是它）
   */
  autoCreditScore: number;
  /**
   * 信用纠偏记录（新的在前；过期与撤销的也在里面）
   */
  adjustments: AdminCreditAdjustmentDto[];
}

export interface AdminUserDto {
  /**
   * 用户 id
   */
  id: string;
  /**
   * 昵称
   */
  nickname: string;
  /**
   * 角色列表 —— B 端据此判断是否具备运营角色
   */
  roles: ("member" | "host" | "operator" | "admin")[];
}

export interface AdminUserPageDto {
  /**
   * 当前页的用户
   */
  list: AdminUserRowDto[];
  /**
   * **过滤后**的总条数（不是全表条数）
   */
  total: number;
}

export interface AdminUserRowDto {
  /**
   * 用户 ID
   */
  id: string;
  /**
   * 昵称
   */
  nickname: string;
  /**
   * **掩码后**的手机号（138****8000）；没有手机号（微信登录）是 `-`
   */
  phone: string;
  /**
   * 有效信用分（人工纠偏有效期内是调整值）
   */
  creditScore: number;
  /**
   * 账号状态（ACTIVE / BANNED）
   */
  status: string;
  /**
   * 注册时间（ISO 8601）
   */
  createdAt: string;
}

export interface AdminUserStatsDto {
  /**
   * 注册用户总数
   */
  totalUsers: number;
  /**
   * 平均信用分（系统自动算分的均值，不含人工纠偏）；空库为 null（不是 0）
   */
  averageCreditScore: number | null;
}

export interface AdministrativeDivisionDto {
  /**
   * 行政区划代码（GB/T 2260）
   */
  code: string;
  /**
   * 展示用短名，与用户口语一致（「浦东」而非「浦东新区」）
   */
  name: string;
  /**
   * 行政区划正式名称
   */
  fullName: string;
  /**
   * 所属城市代码；这一项本身是城市时为 null
   */
  cityCode: string | null;
}

export interface AiDebugAiStatusDto {
  /**
   * AI 微服务是否连通（真实探测 `/health` 的结果）；false 时界面显示「当前为纯结构化检索」
   */
  available: boolean;
}

export interface AiDebugChannelDto {
  /**
   * 通道名：sparse 稀疏 BM25 / dense 稠密向量
   */
  channel: "sparse" | "dense";
  /**
   * 本次是否可用；不可用时显示「缺席」而不是空列表
   */
  available: boolean;
  /**
   * 缺席原因；可用时为 null
   */
  unavailableReason: string | null;
  /**
   * 该通道的命中列表（按通道内排名）
   */
  hits: AiDebugHitDto[];
}

export interface AiDebugChannelRanksDto {
  /**
   * 稀疏通道内排名；未命中为 null
   */
  sparse: number | null;
  /**
   * 稠密通道内排名；未命中为 null
   */
  dense: number | null;
}

export interface AiDebugConfigDto {
  /**
   * RRF 融合常数 k
   */
  rrfK: number;
  /**
   * 向量模型名；拿不到查询向量时为 null
   */
  embeddingModel: string | null;
}

export interface AiDebugContributionDto {
  /**
   * 通道名
   */
  channel: "sparse" | "dense";
  /**
   * 该通道内的排名
   */
  rank: number;
  /**
   * 这一路对融合分的贡献 1 / (k + rank)
   */
  term: number;
}

export interface AiDebugEvalSnapshotDto {
  /**
   * 评测日期（YYYY-MM-DD，取自结果文件名）
   */
  date: string;
  /**
   * 意图口径：rules 规则版 / llm 模型版
   */
  intentMode: "rules" | "llm";
  /**
   * 样本量（评测集条数）
   */
  sampleSize: number;
  /**
   * 结果文件名（便于追溯到 evals/results/ 下的原件）
   */
  file: string;
  /**
   * 各策略指标
   */
  strategies: AiDebugEvalStrategyDto[];
}

export interface AiDebugEvalStrategyDto {
  /**
   * 策略名（如 sparse / dense / hybrid-all）
   */
  strategy: string;
  /**
   * Recall@10 均值
   */
  avgRecall: number;
  /**
   * MRR 均值
   */
  avgMrr: number;
  /**
   * NDCG@10 均值
   */
  avgNdcg: number;
  /**
   * 无解 query 被返回了结果的条数（越低越好）
   */
  noMatchFalsePositive: number;
  /**
   * 总误召回条数
   */
  totalFalsePositives: number;
}

export interface AiDebugExcludedDto {
  /**
   * 活动标识
   */
  activityId: string;
  /**
   * 活动标题
   */
  title: string;
  /**
   * 排除原因（至少一条），如「超出预算（人均 128 元 > 50 元）」「已满员」
   */
  reasons: string[];
}

export interface AiDebugFallbackDto {
  /**
   * 活动标识
   */
  activityId: string;
  /**
   * 活动标题
   */
  title: string;
}

export interface AiDebugFusedItemDto {
  /**
   * 活动标识
   */
  activityId: string;
  /**
   * 活动标题
   */
  title: string;
  /**
   * 库里的类别枚举（大写）
   */
  category: string;
  /**
   * 区域中文名；活动没填为 null
   */
  district: string | null;
  /**
   * 人均费用（分）；免费或未填为 null
   */
  feeCents: number | null;
  /**
   * 开始时刻（ISO 8601）
   */
  scheduledAt: string;
  /**
   * 招募人数
   */
  capacity: number;
  /**
   * 已报名人数
   */
  enrolledCount: number;
  /**
   * 是否官方活动
   */
  isOfficial: boolean;
  /**
   * 团长有效信用分（人工纠偏在有效期内时是调整值）
   */
  hostCreditScore: number;
  /**
   * 各路通道内的排名；未命中为 null
   */
  channelRanks: AiDebugChannelRanksDto;
  /**
   * RRF 融合得分；兜底层的结果没有通道命中，得分为 0
   */
  rrfScore: number;
  /**
   * 融合分的构成；各项相加等于 rrfScore
   */
  contributions: AiDebugContributionDto[];
  /**
   * 同分 tie-break 标记
   */
  tieBreak: AiDebugTieBreakDto;
  /**
   * 匹配度 0–100（融合分归一化）
   */
  matchScore: number;
  /**
   * 匹配理由（每条结果都有，缺了就用规则文案补）
   */
  reason: string;
  /**
   * 理由来源：llm = AI 服务返回且该批未降级；rules = 平台侧规则文案；unknown = AI 服务返回但该批已降级、逐条来源不可分
   */
  reasonSource: "llm" | "rules" | "unknown";
  /**
   * 通过结构过滤但没被任何通道命中、靠兜底层保留
   */
  fromFallback: boolean;
}

export interface AiDebugHitDto {
  /**
   * 活动标识
   */
  activityId: string;
  /**
   * 活动标题
   */
  title: string;
  /**
   * 该通道内的排名（1 起）
   */
  rank: number;
  /**
   * 该通道内的原始分数（稀疏是 BM25 分，稠密是余弦相似度）
   */
  score: number;
}

export interface AiDebugIntentDto {
  /**
   * 类别（库里的枚举大写，如 SPORTS）
   */
  categories: string[];
  /**
   * 类别之间的关系：all = 每个都要满足，any = 任一满足
   */
  categoryMode: "all" | "any";
  /**
   * 城市编码（GB/T 2260）；试跑不带用户上下文，一律是产品默认城市
   */
  cityCode: string;
  /**
   * 区域中文名；未识别到为 null
   */
  district: string | null;
  /**
   * 区域编码（GB/T 2260）；未识别到为 null
   */
  districtCode: string | null;
  /**
   * 预算硬上限（分）；未识别到为 null
   */
  budgetCents: number | null;
  /**
   * 一天中的最早开始小时（0–23）；未识别到为 null
   */
  earliestHour: number | null;
  /**
   * 一天中的最晚开始小时（0–23）；未识别到为 null
   */
  latestHour: number | null;
  /**
   * 意图来自模型（llm）还是规则降级（rules）
   */
  source: "llm" | "rules";
}

export interface AiDebugMatchLogDto {
  /**
   * 匹配记录标识
   */
  id: string;
  /**
   * 用户的自然语言查询词
   */
  query: string;
  /**
   * 那次匹配是否走了降级路径
   */
  degraded: boolean;
  /**
   * 那次匹配的耗时（毫秒）
   */
  latencyMs: number;
  /**
   * 记录时间（ISO 8601）
   */
  createdAt: string;
}

export interface AiDebugMatchLogPageDto {
  /**
   * 当前页的记录
   */
  items: AiDebugMatchLogDto[];
  /**
   * **过滤后**的总条数（不是全表条数）—— 前端据此算总页数
   */
  total: number;
}

export interface AiDebugRecallDto {
  /**
   * 参与打分的两路通道（结构过滤不在其中）
   */
  channels: AiDebugChannelDto[];
  /**
   * 结构过滤后的候选数量
   */
  candidateCount: number;
  /**
   * 被排除的候选及原因
   */
  excluded: AiDebugExcludedDto[];
  /**
   * 兜底层保留的活动
   */
  fallback: AiDebugFallbackDto[];
}

export interface AiDebugRunRequestDto {
  /**
   * 自然语言描述，如「周末滨江羽毛球，50元以内，新手友好」
   */
  query: string;
  /**
   * 返回条数上限；缺省 10
   */
  limit?: number;
}

export interface AiDebugRunResponseDto {
  /**
   * 本次试跑的查询词
   */
  query: string;
  /**
   * 识别出的意图
   */
  intent: AiDebugIntentDto;
  /**
   * 召回明细
   */
  recall: AiDebugRecallDto;
  /**
   * 最终排序（空数组 = 没有满足条件的活动）
   */
  fused: AiDebugFusedItemDto[];
  /**
   * 整体是否降级（任一环节降级即 true）
   */
  degraded: boolean;
  /**
   * 降级原因：intent 意图降级 / embedding 稠密通道缺席 / reason 理由降级
   */
  degradeReasons: ("intent" | "embedding" | "reason")[];
  /**
   * 是否触发冷启动排序
   */
  coldStart: boolean;
  /**
   * 本次试跑耗时（毫秒）
   */
  latencyMs: number;
  /**
   * 本次试跑实际使用的配置
   */
  config: AiDebugConfigDto;
}

export interface AiDebugTieBreakDto {
  /**
   * 是否与列表内另一条结果同分（页面只在 true 时标「同分」）
   */
  applied: boolean;
  /**
   * 报名人数（热度）
   */
  enrolledCount: number;
  /**
   * 团长有效信用分
   */
  hostCreditScore: number;
}

export interface AuthTokensDto {
  /**
   * 访问令牌（放在 Authorization 头里）
   */
  accessToken: string;
  /**
   * 刷新令牌
   */
  refreshToken: string;
  /**
   * 访问令牌有效期（秒）
   */
  expiresIn: number;
}

export interface CancelActivityDto {
  reason?: string;
}

export interface CopywritingRequestDto {
  title: string;
  description?: string;
  category?:
    "sports" | "food" | "outdoor" | "culture" | "boardgame" | "study" | "other";
  city?: string;
  /**
   * ISO8601 时间
   */
  scheduledAt?: string;
  capacity?: number;
  feeMode?: "free" | "aa" | "fixed";
  /**
   * 费用（分）；AA 模式为人均
   */
  feeCents?: number;
}

export interface CopywritingResponseDto {
  /**
   * 活动标题
   */
  title: string;
  /**
   * 活动描述
   */
  description: string;
  /**
   * 活动标签
   */
  tags: string[];
  /**
   * 文案来源：ai = 模型生成；fallback = 帮写失败，保留用户输入
   */
  engine: "ai" | "fallback";
  /**
   * 是否走了降级路径（帮写失败）
   */
  degraded: boolean;
}

export interface CoverUploadUrlRequestDto {
  fileName: string;
  /**
   * 图片内容类型（image/jpeg / image/png / image/webp）
   */
  contentType: string;
  /**
   * 文件大小（字节）
   */
  size: number;
}

export interface CoverUploadUrlResponseDto {
  /**
   * 预签名 PUT 地址 —— 客户端把文件直传到这里，文件不经过业务后端
   */
  uploadUrl: string;
  /**
   * 对象存储中的对象标识 —— 发局时回传它
   */
  coverKey: string;
  /**
   * 该封面图的可访问地址（由后端派生）
   */
  coverUrl: string;
  /**
   * 上传地址有效期（秒）
   */
  expiresIn: number;
}

export interface CreateActivityDto {
  /**
   * 活动主题（1–60 字）；只含空白字符视为未填
   */
  title: string;
  /**
   * 封面图的对象标识（对象存储 key，由上传地址接口取得）—— 不是可访问地址
   */
  coverKey?: string;
  /**
   * 活动描述（最长 2000 字）—— 会参与发布前的文本合规检测
   */
  description?: string;
  /**
   * 活动分类
   */
  category:
    "sports" | "food" | "outdoor" | "culture" | "boardgame" | "study" | "other";
  /**
   * 活动标签（最多 10 个，每个最长 20 字）—— 也是初始检索词的来源
   */
  tags?: string[];
  /**
   * 城市名（中文）—— 行政区划编码由后端在 Repository 边界补齐
   */
  city: string;
  /**
   * 区/县名（中文，**必填**）—— 会归一成字典里的短名（「浦东新区」→「浦东」）再落库；必须属于所选城市（后端在**城市内**反查区编码，解析不出即拒绝发布）
   */
  district: string;
  /**
   * 详细地址（可省略，最长 200 字）
   */
  address?: string;
  /**
   * 场地设施说明（详情页地点行下方的副标题）
   */
  venueNotes?: string;
  /**
   * 装备清单（详情页「装备自备与提供清单」区块）
   */
  equipmentNotes?: string;
  /**
   * 集合特征（团长自填的线下相认依据，例：「穿蓝色冲锋衣，3 号场门口」）
   */
  meetingFeature?: string;
  /**
   * 团长自填的手机号（该活动的联系方式，**必填**）—— 不进合规规则层
   */
  hostContactPhone: string;
  /**
   * 纬度（可省略）—— 本期地理粒度只到行政区划，且当前没有查询读它，所以不强制
   */
  latitude?: number;
  /**
   * 经度（可省略）—— 同 `latitude`，不强制、不参与检索
   */
  longitude?: number;
  /**
   * 活动开始时间（ISO8601）；必须晚于当前时间
   */
  scheduledAt: string;
  /**
   * 活动时长（分钟，15–1440）；结束时刻由后端按「开始时间 + 时长」算出并落库
   */
  durationMinutes?: number;
  /**
   * 招募人数上限（3–500）—— 平台成局门槛是 3 人，低于门槛的局永远成不了局
   */
  capacity: number;
  /**
   * 费用模式：免费 / AA 均摊 / 固定费用。⚠️ 仅作展示与分摊参考，MVP 不做在线支付
   */
  feeMode?: "free" | "aa" | "fixed";
  /**
   * 费用（分）；AA 模式为人均
   */
  feeCents?: number;
}

export interface CreateEnrollmentDto {
  /**
   * 紧急联系人姓名 —— **可省略**，省略时复用账号上已保存的紧急联系人（都省且从未存过才拒绝）
   */
  emergencyContactName?: string;
  /**
   * 紧急联系人电话（加密存储）—— **可省略**，语义同紧急联系人姓名；⚠️ 只给一个不成立
   */
  emergencyContactPhone?: string;
  /**
   * 必须为 true —— 未勾选《线下活动安全免责协议》不得报名
   */
  agreementAccepted: boolean;
}

export interface CreateReportDto {
  /**
   * 被举报对象类型：活动或用户
   */
  targetType: "activity" | "user";
  /**
   * 被举报对象 id（活动 id 或用户 id）
   */
  targetId: string;
  /**
   * 举报原因（1–500 字，必填）
   */
  reason: string;
}

export interface CreditRecordDto {
  /**
   * 变动记录 ID
   */
  id: string;
  /**
   * 用户 ID
   */
  userId: string;
  /**
   * 变动值（正负都记）
   */
  delta: number;
  /**
   * 变动前的信用分
   */
  scoreBefore: number;
  /**
   * 变动后的信用分
   */
  scoreAfter: number;
  /**
   * 变动来源：auto = 自动重算；manual = 人工调整
   */
  source: "auto" | "manual";
  /**
   * 变动原因
   */
  reason: string;
  /**
   * 人工调整的到期时刻（自动重算为空）
   */
  expiresAt: string | null;
  /**
   * 发生时间
   */
  createdAt: string;
}

export interface CreditRecordListDto {
  /**
   * 信用分变动记录
   */
  items: CreditRecordDto[];
}

export interface DiscoverDto {
  /**
   * 自然语言描述，如「周末滨江羽毛球，50元以内，新手友好」
   */
  query: string;
  latitude?: number;
  longitude?: number;
  city?: string;
  limit?: number;
}

export interface DiscoveryIntentDto {
  /**
   * 识别到的活动类别（大写）
   */
  categories: string[];
  /**
   * 多个类别之间的关系：all = 全部满足，any = 任一满足
   */
  categoryMode?: "all" | "any";
  /**
   * 城市行政区划代码（GB/T 2260）—— 结构过滤必选维度
   */
  cityCode?: string;
  /**
   * 区域行政区划代码（GB/T 2260）
   */
  districtCode?: string;
  /**
   * 区域中文名（展示与日志用）
   */
  district?: string;
  /**
   * 预算上限（分）
   */
  budgetCents?: number;
  /**
   * 一天中的最早开始小时（含），0–23
   */
  earliestHour?: number;
  /**
   * 一天中的最晚开始小时（含），0–23
   */
  latestHour?: number;
  /**
   * 绝对日期区间起点（ISO 日期串）
   */
  dateFrom?: string;
  /**
   * 绝对日期区间终点（ISO 日期串）
   */
  dateTo?: string;
}

export interface DiscoveryItemDto {
  /**
   * 活动 ID
   */
  id: string;
  /**
   * 发起人 ID
   */
  hostId: string;
  /**
   * 发起人昵称
   */
  hostNickname: string;
  /**
   * 发起人头像 —— 没有上传过就是 null
   */
  hostAvatarUrl: string | null;
  /**
   * 发起人信用分（0–100）
   */
  hostCreditScore: number;
  /**
   * 发起人的评价均分（保留一位小数）；无评价时为 null（前端显示「暂无评价」）
   */
  hostRatingAverage: number | null;
  /**
   * 发起人的评价条数（不含「未到场」标记）
   */
  hostRatingCount: number;
  /**
   * 是否为官方种子活动（冷启动期优先推荐）
   */
  isOfficial: boolean;
  /**
   * 活动标题
   */
  title: string;
  /**
   * 封面图地址
   */
  coverUrl: string | null;
  /**
   * 活动详情
   */
  description: string;
  /**
   * 活动类别
   */
  category:
    "sports" | "food" | "outdoor" | "culture" | "boardgame" | "study" | "other";
  /**
   * 活动标签
   */
  tags: string[];
  /**
   * 所在城市（中文名）
   */
  city: string;
  /**
   * 所在区域（中文名）
   */
  district: string | null;
  /**
   * 行政区划代码（GB/T 2260）—— 结构过滤与排序用；中文名保留给展示
   */
  cityCode: string | null;
  /**
   * 行政区划代码（GB/T 2260）—— 结构过滤与排序用；中文名保留给展示
   */
  districtCode: string | null;
  /**
   * 详细地址
   */
  address: string | null;
  /**
   * 场地设施说明（团长写）—— 详情页地点行下方的副标题；没写就是 null
   */
  venueNotes: string | null;
  /**
   * 装备清单（团长写）—— 详情页「装备自备与提供清单」区块；没写就是 null
   */
  equipmentNotes: string | null;
  /**
   * 集合特征（团长写）—— 线下相认的依据；没写就是 null（页面显示占位说明，不编）
   */
  meetingFeature: string | null;
  /**
   * 纬度；本期可为空（地理粒度只到行政区划，不提供公里级距离）
   */
  latitude: number | null;
  /**
   * 经度；本期可为空（地理粒度只到行政区划，不提供公里级距离）
   */
  longitude: number | null;
  /**
   * 开始时间（ISO8601）
   */
  scheduledAt: string;
  /**
   * 时长（分钟）
   */
  durationMinutes: number;
  /**
   * 名额上限
   */
  capacity: number;
  /**
   * 已报名人数
   */
  enrolledCount: number;
  /**
   * 费用模式
   */
  feeMode: "free" | "aa" | "fixed";
  /**
   * 费用（分）；AA 模式为人均
   */
  feeCents: number | null;
  /**
   * 活动状态
   */
  status:
    | "draft"
    | "open"
    | "full"
    | "ongoing"
    | "completed"
    | "cancelled"
    | "offline";
  /**
   * AI 生成的摘要文案
   */
  aiSummary: string | null;
  /**
   * 创建时间（ISO8601）
   */
  createdAt: string;
  /**
   * 匹配度 0–100（来自融合排序的归一化）
   */
  matchScore?: number;
  /**
   * 一句话匹配理由
   */
  matchReason?: string;
  /**
   * **结构化**匹配理由（位置 / 费用 / 偏好）—— 每条都是真实字段的复述，不含公里数（PRD：理由中不出现公里数）
   */
  matchReasons?: MatchReasonDto[];
}

export interface DiscoveryResultDto {
  /**
   * 匹配到的活动
   */
  items: DiscoveryItemDto[];
  /**
   * 结果摘要（无结果时给发局引导）
   */
  summary: string;
  /**
   * true 表示走了降级路径（AI 超时或不可用）
   */
  degraded: boolean;
  /**
   * 是否触发了冷启动排序（候选不足时的官方优先规则）
   */
  coldStart: boolean;
  /**
   * 结构化意图
   */
  intent: DiscoveryIntentDto;
}

export interface EmergencyContactDto {
  /**
   * 紧急联系人姓名（仅本人与平台可见）
   */
  name: string;
  /**
   * 紧急联系人电话（仅本人与平台可见）
   */
  phone: string;
}

export interface EnrollmentDto {
  /**
   * 报名记录 ID
   */
  id: string;
  /**
   * 活动 ID
   */
  activityId: string;
  /**
   * 报名人 ID
   */
  userId: string;
  /**
   * 报名人昵称
   */
  userNickname: string;
  /**
   * 报名状态
   */
  status: "pending" | "confirmed" | "cancelled" | "attended";
  /**
   * 紧急联系人姓名 —— **仅本人视角可见**，其它视角为 null（紧急联系人只对本人与平台可见）
   */
  emergencyContactName: string | null;
  /**
   * 紧急联系人电话 —— **永远返回掩码**，不返回明文
   */
  emergencyContactPhone: string;
  /**
   * 勾选免责协议的时间（ISO8601）
   */
  agreementAcceptedAt: string;
  /**
   * 创建时间（ISO8601）
   */
  createdAt: string;
}

export interface EnrollmentExportDto {
  /**
   * 预签名 S3 下载链接（15 分钟时效）；H5 直接跳转，小程序用 wx.downloadFile + wx.openDocument
   */
  url: string;
  /**
   * 链接有效期（秒）
   */
  expiresIn: number;
}

export interface ErrorBodyDto {
  /**
   * 错误码 —— 前端按 code 分支，不按 HTTP 状态猜
   */
  code: string;
  /**
   * 错误文案
   */
  message: string;
  /**
   * 补充信息（参数校验失败时是字段级约束）
   */
  details?: unknown;
}

export interface ErrorDto {
  /**
   * 错误详情
   */
  error: ErrorBodyDto;
}

export interface HostContactDto {
  /**
   * 团长填写的手机号；未提供或无法解密时为 null（页面按「尚未提供」处理）
   */
  phone: string | null;
}

export interface LoginBySmsDto {
  /**
   * 手机号
   */
  phone: string;
  /**
   * 短信验证码
   */
  code: string;
}

export interface MatchReasonDto {
  /**
   * 理由的种类 —— 前端据此选图标（位置 / 费用 / 偏好）
   */
  type: "location" | "cost" | "preference";
  /**
   * 一句话理由（≤40 字）；每条都是真实字段的复述
   */
  text: string;
}

export interface MeProfileDto {
  /**
   * 用户 ID
   */
  id: string;
  /**
   * 昵称
   */
  nickname: string;
  /**
   * 头像地址
   */
  avatarUrl: string | null;
  /**
   * 有效信用分（0–100）：人工纠偏有效期内为调整值，否则为自动算分
   */
  creditScore: number;
  /**
   * 评价均分（保留一位小数）；无评价时为 null（前端显示「暂无评价」）
   */
  ratingAverage: number | null;
  /**
   * 评价条数
   */
  ratingCount: number;
  /**
   * 履约率 0–1（没有明确结论时为 1 —— 没有证据就不惩罚）
   */
  fulfillmentRate: number;
  /**
   * 已确认到场次数
   */
  attendedCount: number;
  /**
   * 明确未到场次数
   */
  absentCount: number;
  /**
   * 成局次数（作为发起人且已结束的活动数）：activities WHERE hostId = me AND endsAt <= now AND status != CANCELLED
   */
  hostedCount: number;
  /**
   * 常住城市（中文名）
   */
  city: string | null;
  /**
   * 常住区域（中文名）
   */
  district: string | null;
  /**
   * 常住城市（行政区划代码）
   */
  cityCode: string | null;
  /**
   * 常住区域（行政区划代码）
   */
  districtCode: string | null;
  /**
   * 偏好标签（活动类别）
   */
  preferenceTags: string[];
  /**
   * 偏好细分标签（用户真正勾的那几个）—— 回显用
   */
  preferenceSubTags: string[];
}

export interface MyEnrollmentDto {
  /**
   * 报名记录 ID
   */
  id: string;
  /**
   * 活动 ID
   */
  activityId: string;
  /**
   * 报名人 ID
   */
  userId: string;
  /**
   * 报名人昵称
   */
  userNickname: string;
  /**
   * 报名状态
   */
  status: "pending" | "confirmed" | "cancelled" | "attended";
  /**
   * 活动**当前**标题（取当前值，不做报名时的快照）—— 活动已被删除时为 null
   */
  activityTitle: string | null;
  /**
   * 活动开始时间（ISO8601）—— 活动已被删除时为 null
   */
  activityStartsAt: string | null;
  /**
   * 紧急联系人姓名 —— **仅本人视角可见**，其它视角为 null（紧急联系人只对本人与平台可见）
   */
  emergencyContactName: string | null;
  /**
   * 紧急联系人电话 —— **永远返回掩码**，不返回明文
   */
  emergencyContactPhone: string;
  /**
   * 勾选免责协议的时间（ISO8601）
   */
  agreementAcceptedAt: string;
  /**
   * 创建时间（ISO8601）
   */
  createdAt: string;
}

export interface OfficialActivityStatsDto {
  /**
   * 进行中的官方局：带官方标记、可报名、且尚未结束
   */
  ongoingOfficial: number;
  /**
   * 今日新增官方局（日界固定东八区，与运营看板同一口径）
   */
  todayNewOfficial: number;
  /**
   * 草稿态官方局：存了还没上线（B04 大盘第三格；稿上那格是算不出来的「带动新用户」，不画）
   */
  draftOfficial: number;
  /**
   * 已满员且仍在进行中的官方局（B04 环形图用它除以 ongoingOfficial 画真实满员率）
   */
  fullOfficial: number;
}

export interface OfficialHostDto {
  /**
   * 官方身份的账号标识
   */
  id: string;
  /**
   * 官方身份的昵称 —— C 端活动卡与详情页展示的就是它
   */
  nickname: string;
  /**
   * 官方身份的头像；没上传过就是 null（前端退回首字徽章）
   */
  avatarUrl?: string | null;
  /**
   * 信用分（0–100）—— 冷启动排序里「官方优先」之后按它降序，所以官方身份之间的分值差异会影响排序
   */
  creditScore: number;
  /**
   * 该身份**曾上线**的官方局数量（草稿不计）—— B04 身份卡副标题用它区分各个身份；0 表示还没发过
   */
  publishedOfficialCount: number;
}

export interface PendingReviewActivityDto {
  /**
   * 活动 ID
   */
  id: string;
  /**
   * 活动标题
   */
  title: string;
  /**
   * 活动结束时间（ISO8601）
   */
  endsAt: string;
  /**
   * 未取消的报名者总数
   */
  participantCount: number;
  /**
   * 已评价的人数
   */
  reviewedCount: number;
}

export interface PendingReviewActivityListDto {
  /**
   * 待评价活动列表
   */
  items: PendingReviewActivityDto[];
}

export interface PreferencesDto {
  /**
   * 偏好标签（活动类别）
   */
  preferenceTags: string[];
  /**
   * 偏好细分标签（用户真正勾的那几个）—— 回显用
   */
  preferenceSubTags: string[];
  /**
   * 常住城市（中文名）
   */
  city: string | null;
  /**
   * 常住区域（中文名）
   */
  district: string | null;
  /**
   * 常住城市（行政区划代码）
   */
  cityCode: string | null;
  /**
   * 常住区域（行政区划代码）
   */
  districtCode: string | null;
}

export interface PublicProfileDto {
  /**
   * 用户 ID
   */
  id: string;
  /**
   * 昵称
   */
  nickname: string;
  /**
   * 头像地址
   */
  avatarUrl: string | null;
  /**
   * 有效信用分（0–100）
   */
  creditScore: number;
  /**
   * 评价均分（保留一位小数）；无评价时为 null
   */
  ratingAverage: number | null;
  /**
   * 评价条数
   */
  ratingCount: number;
}

export interface ReviewDto {
  /**
   * 评价记录 ID
   */
  id: string;
  /**
   * 活动 ID
   */
  activityId: string;
  /**
   * 活动标题
   */
  activityTitle: string;
  /**
   * 评价人（团长）的昵称
   */
  reviewerNickname: string;
  /**
   * 被评价人 ID
   */
  revieweeId: string;
  /**
   * 被评价人（参加者）的昵称
   */
  revieweeNickname: string;
  /**
   * 评分 1–5 星；标记「未到场」时为 null
   */
  rating: number | null;
  /**
   * 短评，可选
   */
  comment: string | null;
  /**
   * 是否到场（履约率的输入）
   */
  attended: boolean;
  /**
   * 评价时间
   */
  createdAt: string;
}

export interface ReviewListDto {
  /**
   * 评价列表
   */
  items: ReviewDto[];
}

export interface SubmitReviewDto {
  /**
   * 评分 1–5 星；确认到场时必填，标记未到场时不能填
   */
  rating?: number | null;
  /**
   * 短评，可选（≤200 字）；只在给出的人与收到的人两端可见
   */
  comment?: string | null;
  /**
   * 是否到场，默认 true；为 false 表示「标记未到场」（不计入评价条数，但计入履约率）
   */
  attended?: boolean;
}

export interface UpdateEmergencyContactDto {
  /**
   * 紧急联系人姓名（加密存储）
   */
  name: string;
  /**
   * 紧急联系人电话（加密存储）
   */
  phone: string;
}

export interface UpdatePreferencesDto {
  /**
   * 偏好标签（活动类别）；**传空数组表示清空**，不传表示不动
   */
  preferenceTags?: (
    | "sports"
    | "food"
    | "outdoor"
    | "culture"
    | "boardgame"
    | "study"
    | "walking"
    | "music"
  )[];
  /**
   * 偏好**细分标签**（用户真正勾的那几个）—— 回显用。**给了它就以它为准**（类目由服务端推导）；不给才用 preferenceTags
   */
  preferenceSubTags?: string[];
  /**
   * 常住城市（行政区划代码，GB/T 2260）
   */
  homeCityCode?: string;
  /**
   * 常住区域（行政区划代码，GB/T 2260）
   */
  homeDistrictCode?: string;
}

export interface UserProfileDto {
  /**
   * 用户 ID
   */
  id: string;
  /**
   * 昵称
   */
  nickname: string;
  /**
   * 头像地址
   */
  avatarUrl: string | null;
  /**
   * 信用分（展示用，0–100，越高越可信）
   */
  creditScore: number;
  /**
   * 账号状态
   */
  status: "active" | "banned" | "inactive";
  /**
   * 用户角色
   */
  roles: string[];
  /**
   * 偏好标签（活动类别）
   */
  preferenceTags: string[];
  /**
   * 偏好细分标签（用户真正勾的那几个）—— 回显用；类目由它推导
   */
  preferenceSubTags: string[];
  /**
   * 常住城市（中文名，展示用）
   */
  city: string | null;
  /**
   * 常住区域（中文名，展示用）
   */
  district: string | null;
  /**
   * 常住城市（行政区划代码，GB/T 2260）
   */
  cityCode: string | null;
  /**
   * 常住区域（行政区划代码，GB/T 2260）
   */
  districtCode: string | null;
}

export interface WechatLoginDto {
  /**
   * 小程序 wx.login 拿到的临时凭证
   */
  code: string;
  /**
   * 用户昵称（微信不返回昵称，必须由用户自己填）
   */
  nickname?: string;
  /**
   * 头像地址
   */
  avatarUrl?: string;
  /**
   * 手机号（选填；加密存储，同一手机号只对应一个账号）
   */
  phone?: string;
  /**
   * 偏好标签（活动类别）。取值是共享契约里的 PreferenceTag —— 设计稿的细分标签由前端映射后提交
   */
  preferenceTags?: (
    | "sports"
    | "food"
    | "outdoor"
    | "culture"
    | "boardgame"
    | "study"
    | "walking"
    | "music"
  )[];
  /**
   * 偏好**细分标签**（用户真正勾的那几个）—— 回显用。**给了它就以它为准**（类目由服务端推导）；不给才用 preferenceTags
   */
  preferenceSubTags?: string[];
  /**
   * 常住城市（行政区划代码，GB/T 2260）
   */
  homeCityCode?: string;
  /**
   * 常住区域（行政区划代码，GB/T 2260）
   */
  homeDistrictCode?: string;
}

export interface WechatLoginResponseDto {
  /**
   * 访问令牌（放在 Authorization 头里）
   */
  accessToken: string;
  /**
   * 刷新令牌
   */
  refreshToken: string;
  /**
   * 访问令牌有效期（秒）
   */
  expiresIn: number;
  /**
   * 用户资料
   */
  user: UserProfileDto;
}
