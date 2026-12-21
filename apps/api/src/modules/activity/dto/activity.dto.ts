import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  IsArray,
  IsEnum,
  IsInt,
  IsISO8601,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
// ⚠️ 人数上下限**不在这里写死数字**，也**不运行时 import shared**（shared 只发 .ts 源码，
// CommonJS 的 api require 不了）—— 取值在 `common/constants/activity-capacity.ts`，
// 那里用 `typeof MinActivityCapacity` 与契约做了编译期绑定，改门槛必须两处一起改。
import {
  MAX_ACTIVITY_CAPACITY,
  MIN_ACTIVITY_CAPACITY,
} from "../../../common/constants/activity-capacity";

export enum ActivityCategoryDto {
  SPORTS = "sports",
  FOOD = "food",
  OUTDOOR = "outdoor",
  CULTURE = "culture",
  BOARDGAME = "boardgame",
  STUDY = "study",
  OTHER = "other",
}

export enum ActivityStatusDto {
  DRAFT = "draft",
  OPEN = "open",
  FULL = "full",
  ONGOING = "ongoing",
  COMPLETED = "completed",
  CANCELLED = "cancelled",
  OFFLINE = "offline",
}

export enum FeeModeDto {
  FREE = "free",
  AA = "aa",
  FIXED = "fixed",
}

/** 广场列表查询。 */
export class ActivityQueryDto {
  @ApiPropertyOptional({ enum: ActivityCategoryDto })
  @IsOptional()
  @IsEnum(ActivityCategoryDto)
  category?: ActivityCategoryDto;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  city?: string;

  @ApiPropertyOptional({ description: "开始日期 YYYY-MM-DD" })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  keyword?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsLatitude()
  latitude?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  longitude?: number;

  @ApiPropertyOptional({ default: 10000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(100)
  @Max(50_000)
  radiusM?: number;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

/** 发局请求。 */
export class CreateActivityDto {
  @ApiProperty({
    description: "活动主题（1–60 字）；只含空白字符视为未填",
    maxLength: 60,
    example: "周六滨江羽毛球新手局",
  })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  title!: string;

  @ApiPropertyOptional({
    description:
      "封面图的对象标识（对象存储 key，由上传地址接口取得）—— 不是可访问地址",
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  coverKey?: string;

  @ApiPropertyOptional({
    description: "活动描述（最长 2000 字）—— 会参与发布前的文本合规检测",
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiProperty({
    description: "活动分类",
    enum: ActivityCategoryDto,
  })
  @IsEnum(ActivityCategoryDto)
  category!: ActivityCategoryDto;

  @ApiPropertyOptional({
    description:
      "活动标签（最多 10 个，每个最长 20 字）—— 也是初始检索词的来源",
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @ApiProperty({
    description: "城市名（中文）—— 行政区划编码由后端在 Repository 边界补齐",
    example: "上海",
  })
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  city!: string;

  @ApiProperty({
    description:
      "区/县名（中文，**必填**）—— 会归一成字典里的短名（「浦东新区」→「浦东」）再落库；" +
      "必须属于所选城市（后端在**城市内**反查区编码，解析不出即拒绝发布）",
    example: "浦东",
  })
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  district!: string;

  @ApiPropertyOptional({
    description: "详细地址（可省略，最长 200 字）",
    example: "滨江大道 100 号 3 号场",
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  address?: string;

  @ApiPropertyOptional({
    description: "场地设施说明（详情页地点行下方的副标题）",
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  venueNotes?: string;

  @ApiPropertyOptional({
    description: "装备清单（详情页「装备自备与提供清单」区块）",
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  equipmentNotes?: string;

  @ApiPropertyOptional({
    description:
      "集合特征（团长自填的线下相认依据，例：「穿蓝色冲锋衣，3 号场门口」）",
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  meetingFeature?: string;

  /**
   * 团长自填的手机号 —— 该活动的联系方式（可省略）。
   *
   * ⚠️ **它不进合规规则层**：规则层里有手机号形态的检测规则
   * （`matchSensitiveWords` 会命中 `1[3-9]\d{9}`），
   * 它若也过那一层，**每个合法号码都会被当成引流拒掉**。
   * 它有自己的字段与自己的格式校验。
   *
   * ⚠️ **它不进 `ActivityDto`** —— 详情接口对所有登录用户开放，
   * 放进去就等于把手机号发给未报名者。读取走独立端点。
   */
  @ApiProperty({
    description:
      "团长自填的手机号（该活动的联系方式，**必填**）—— 不进合规规则层",
    example: "13800138000",
  })
  @IsString()
  @Matches(/^1[3-9]\d{9}$/, { message: "团长联系方式格式不正确" })
  hostContactPhone!: string;

  /**
   * 经纬度 —— **可省略**。
   *
   * ⚠️ 本期地理粒度只到行政区划（PRD §4.1），C 端发局页只收「选区 + 详细地址」；
   * 且当前**没有任何查询读这两列** → 强制必填等于逼前端编数据。
   */
  @ApiPropertyOptional({
    description:
      "纬度（可省略）—— 本期地理粒度只到行政区划，且当前没有查询读它，所以不强制",
  })
  @IsOptional()
  @Type(() => Number)
  @IsLatitude()
  latitude?: number;

  @ApiPropertyOptional({
    description: "经度（可省略）—— 同 `latitude`，不强制、不参与检索",
  })
  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  longitude?: number;

  @ApiProperty({ description: "活动开始时间（ISO8601）；必须晚于当前时间" })
  @IsISO8601()
  scheduledAt!: string;

  @ApiPropertyOptional({
    description:
      "活动时长（分钟，15–1440）；结束时刻由后端按「开始时间 + 时长」算出并落库",
    default: 120,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(15)
  @Max(1440)
  durationMinutes?: number;

  @ApiProperty({
    description:
      "招募人数上限（3–500）—— 平台成局门槛是 3 人，低于门槛的局永远成不了局",
    minimum: MIN_ACTIVITY_CAPACITY,
    maximum: MAX_ACTIVITY_CAPACITY,
    example: 8,
  })
  @Type(() => Number)
  @IsInt()
  @Min(MIN_ACTIVITY_CAPACITY)
  @Max(MAX_ACTIVITY_CAPACITY)
  capacity!: number;

  @ApiPropertyOptional({
    description:
      "费用模式：免费 / AA 均摊 / 固定费用。⚠️ 仅作展示与分摊参考，MVP 不做在线支付",
    enum: FeeModeDto,
    default: FeeModeDto.FREE,
  })
  @IsOptional()
  @IsEnum(FeeModeDto)
  feeMode?: FeeModeDto;

  @ApiPropertyOptional({ description: "费用（分）；AA 模式为人均" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  feeCents?: number;
}

/**
 * 团长联系方式（读取结果）。
 *
 * ⚠️ **`phone` 为 `null` 有两种含义**：团长没填，或密文解不开
 * （密钥轮换后旧密文解不开）。两种都按「尚未提供」处理 ——
 * 页面说明当前无法通过平台联系团长，**不编造、也不报错**。
 */
export class HostContactDto {
  @ApiProperty({
    description:
      "团长填写的手机号；未提供或无法解密时为 null（页面按「尚未提供」处理）",
    nullable: true,
    type: String,
    example: "13800138000",
  })
  phone!: string | null;
}

/** 取消活动请求。 */
export class CancelActivityDto {
  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

/**
 * 请求封面图上传地址。
 *
 * **只收三个字段，不收文件** —— 文件由客户端直传对象存储，
 * 不经过业务后端（那是发局链路上唯一有意义的做法：大文件流经后端会打爆带宽）。
 */
export class CoverUploadUrlRequestDto {
  @ApiProperty({ maxLength: 255 })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  fileName!: string;

  @ApiProperty({
    description: "图片内容类型（image/jpeg / image/png / image/webp）",
    example: "image/jpeg",
  })
  @IsString()
  @MinLength(1)
  contentType!: string;

  @ApiProperty({ description: "文件大小（字节）", minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  size!: number;
}

/** 封面图上传地址。 */
export class CoverUploadUrlResponseDto {
  @ApiProperty({
    description:
      "预签名 PUT 地址 —— 客户端把文件直传到这里，文件不经过业务后端",
  })
  uploadUrl!: string;

  @ApiProperty({
    description: "对象存储中的对象标识 —— 发局时回传它",
  })
  coverKey!: string;

  @ApiProperty({
    description: "该封面图的可访问地址（由后端派生）",
  })
  coverUrl!: string;

  @ApiProperty({ description: "上传地址有效期（秒）" })
  expiresIn!: number;
}

/**
 * AI 帮写文案请求。
 *
 * **字段与用户发局时填的表单一一对应** —— 帮写就是把「已经填的」变成「写得更好的」，
 * 所以它拿得到的东西不该比发局表单多。
 */
export class CopywritingRequestDto {
  @ApiProperty({ maxLength: 60 })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  title!: string;

  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({ enum: ActivityCategoryDto })
  @IsOptional()
  @IsEnum(ActivityCategoryDto)
  category?: ActivityCategoryDto;

  @ApiPropertyOptional({ maxLength: 50 })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  city?: string;

  @ApiPropertyOptional({ description: "ISO8601 时间" })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  scheduledAt?: string;

  @ApiPropertyOptional({
    minimum: MIN_ACTIVITY_CAPACITY,
    maximum: MAX_ACTIVITY_CAPACITY,
  })
  @Type(() => Number)
  @IsInt()
  @Min(MIN_ACTIVITY_CAPACITY)
  @Max(MAX_ACTIVITY_CAPACITY)
  capacity?: number;

  @ApiPropertyOptional({ enum: FeeModeDto })
  @IsOptional()
  @IsEnum(FeeModeDto)
  feeMode?: FeeModeDto;

  @ApiPropertyOptional({ description: "费用（分）；AA 模式为人均" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  feeCents?: number;
}

/**
 * AI 帮写文案响应。
 *
 * `engine = "fallback"` 表示**帮写失败**，返回的是用户自己的输入 ——
 * 前端据此提示「生成失败」，而不是把内容当成生成结果显示。
 */
export class CopywritingResponseDto {
  @ApiProperty({ description: "活动标题" })
  title!: string;

  @ApiProperty({ description: "活动描述" })
  description!: string;

  @ApiProperty({ description: "活动标签", type: [String] })
  tags!: string[];

  @ApiProperty({
    description: "文案来源：ai = 模型生成；fallback = 帮写失败，保留用户输入",
    enum: ["ai", "fallback"],
  })
  engine!: "ai" | "fallback";

  @ApiProperty({ description: "是否走了降级路径（帮写失败）" })
  degraded!: boolean;
}

/**
 * 活动（局）响应体。
 *
 * **类名必须叫 `ActivityDto`** —— `packages/api-client` 的生成器
 * 直接拿 OpenAPI 的 schema 名当 TypeScript 类型名，
 * 改了名字前端 import 就会断（见 design.md D7）。
 */
export class ActivityDto {
  @ApiProperty({ description: "活动 ID", format: "uuid" })
  id!: string;

  @ApiProperty({ description: "发起人 ID", format: "uuid" })
  hostId!: string;

  @ApiProperty({ description: "发起人昵称" })
  hostNickname!: string;

  @ApiProperty({
    description: "发起人头像 —— 没有上传过就是 null",
    nullable: true,
    type: String,
  })
  hostAvatarUrl!: string | null;

  @ApiProperty({ description: "发起人信用分（0–100）" })
  hostCreditScore!: number;

  @ApiProperty({
    description:
      "发起人的评价均分（保留一位小数）；无评价时为 null（前端显示「暂无评价」）",
    nullable: true,
    type: Number,
    example: 4.3,
  })
  hostRatingAverage!: number | null;

  @ApiProperty({
    description: "发起人的评价条数（不含「未到场」标记）",
    example: 5,
  })
  hostRatingCount!: number;

  @ApiProperty({ description: "是否为官方种子活动（冷启动期优先推荐）" })
  isOfficial!: boolean;

  @ApiProperty({ description: "活动标题", maxLength: 60 })
  title!: string;

  @ApiProperty({
    description: "封面图地址",
    nullable: true,
    type: String,
  })
  coverUrl!: string | null;

  @ApiProperty({ description: "活动详情" })
  description!: string;

  @ApiProperty({ description: "活动类别", enum: ActivityCategoryDto })
  category!: ActivityCategoryDto;

  @ApiProperty({ description: "活动标签", type: [String] })
  tags!: string[];

  @ApiProperty({ description: "所在城市（中文名）" })
  city!: string;

  @ApiProperty({
    description: "所在区域（中文名）",
    nullable: true,
    type: String,
  })
  district!: string | null;

  @ApiProperty({
    description:
      "行政区划代码（GB/T 2260）—— 结构过滤与排序用；中文名保留给展示",
    nullable: true,
    type: String,
  })
  cityCode!: string | null;

  @ApiProperty({
    description:
      "行政区划代码（GB/T 2260）—— 结构过滤与排序用；中文名保留给展示",
    nullable: true,
    type: String,
  })
  districtCode!: string | null;

  @ApiProperty({
    description: "详细地址",
    nullable: true,
    type: String,
  })
  address!: string | null;

  @ApiProperty({
    description:
      "场地设施说明（团长写）—— 详情页地点行下方的副标题；没写就是 null",
    nullable: true,
    type: String,
  })
  venueNotes!: string | null;

  @ApiProperty({
    description:
      "装备清单（团长写）—— 详情页「装备自备与提供清单」区块；没写就是 null",
    nullable: true,
    type: String,
  })
  equipmentNotes!: string | null;

  @ApiProperty({
    description:
      "集合特征（团长写）—— 线下相认的依据；没写就是 null（页面显示占位说明，不编）",
    nullable: true,
    type: String,
  })
  meetingFeature!: string | null;

  @ApiProperty({
    description: "纬度；本期可为空（地理粒度只到行政区划，不提供公里级距离）",
    nullable: true,
    type: Number,
  })
  latitude!: number | null;

  @ApiProperty({
    description: "经度；本期可为空（地理粒度只到行政区划，不提供公里级距离）",
    nullable: true,
    type: Number,
  })
  longitude!: number | null;

  @ApiProperty({ description: "开始时间（ISO8601）" })
  scheduledAt!: string;

  @ApiProperty({ description: "时长（分钟）" })
  durationMinutes!: number;

  @ApiProperty({ description: "名额上限" })
  capacity!: number;

  @ApiProperty({ description: "已报名人数" })
  enrolledCount!: number;

  @ApiProperty({ description: "费用模式", enum: FeeModeDto })
  feeMode!: FeeModeDto;

  @ApiProperty({
    description: "费用（分）；AA 模式为人均",
    nullable: true,
    type: Number,
  })
  feeCents!: number | null;

  @ApiProperty({ description: "活动状态", enum: ActivityStatusDto })
  status!: ActivityStatusDto;

  @ApiProperty({
    description: "AI 生成的摘要文案",
    nullable: true,
    type: String,
  })
  aiSummary!: string | null;

  @ApiProperty({ description: "创建时间（ISO8601）" })
  createdAt!: string;
}

/** 活动列表响应体。 */
export class ActivityListDto {
  @ApiProperty({ description: "活动列表", type: [ActivityDto] })
  items!: ActivityDto[];

  @ApiProperty({ description: "当前页码" })
  page!: number;

  @ApiProperty({ description: "每页条数" })
  pageSize!: number;

  @ApiProperty({ description: "总条数" })
  total!: number;
}
