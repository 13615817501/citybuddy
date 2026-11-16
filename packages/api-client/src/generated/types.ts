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
   * 发起人信用分（0–100）
   */
  hostCreditScore: number;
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
   * 纬度
   */
  latitude: number;
  /**
   * 经度
   */
  longitude: number;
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
   * 报名状态
   */
  status: "pending" | "confirmed" | "cancelled" | "attended";
  /**
   * 报名时间（ISO8601）
   */
  createdAt: string;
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
  title: string;
  /**
   * 封面图的对象标识（对象存储 key，由上传地址接口取得）—— 不是可访问地址
   */
  coverKey?: string;
  description?: string;
  category:
    "sports" | "food" | "outdoor" | "culture" | "boardgame" | "study" | "other";
  tags?: string[];
  city: string;
  district?: string;
  address?: string;
  latitude: number;
  longitude: number;
  /**
   * ISO8601 时间
   */
  scheduledAt: string;
  durationMinutes?: number;
  capacity: number;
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
   * 发起人信用分（0–100）
   */
  hostCreditScore: number;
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
   * 纬度
   */
  latitude: number;
  /**
   * 经度
   */
  longitude: number;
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
   * 入场暗号（平台不索取微信号，线下靠暗号相认）
   */
  secretCode: SecretCodeDto | null;
  /**
   * 创建时间（ISO8601）
   */
  createdAt: string;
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

export interface SecretCodeDto {
  /**
   * 暗号短语
   */
  phrase: string;
  /**
   * 暗号类型
   */
  kind: "outfit" | "item" | "action";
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
