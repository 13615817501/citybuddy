import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsString,
  Matches,
} from "class-validator";
import { PREFERENCE_TAGS } from "../../../common/constants/preference-tags";
import { PREFERENCE_SUB_TAGS } from "../../../common/constants/preference-sub-tags";
import {
  ReviewDto,
  CreditRecordDto,
} from "../../activity-feedback/dto/review.dto";

/** 个人中心（本人视角）—— 资料 + 有效信用分 + 评价与履约概况。 */
export class MeProfileDto {
  @ApiProperty({ description: "用户 ID", format: "uuid" })
  id!: string;

  @ApiProperty({ description: "昵称", maxLength: 50 })
  nickname!: string;

  @ApiProperty({ description: "头像地址", nullable: true, type: String })
  avatarUrl!: string | null;

  @ApiProperty({
    description:
      "有效信用分（0–100）：人工纠偏有效期内为调整值，否则为自动算分",
    example: 62,
  })
  creditScore!: number;

  @ApiProperty({
    description:
      "评价均分（保留一位小数）；无评价时为 null（前端显示「暂无评价」）",
    nullable: true,
    type: Number,
    example: 4.3,
  })
  ratingAverage!: number | null;

  @ApiProperty({ description: "评价条数", example: 5 })
  ratingCount!: number;

  @ApiProperty({
    description: "履约率 0–1（没有明确结论时为 1 —— 没有证据就不惩罚）",
    example: 0.8,
  })
  fulfillmentRate!: number;

  @ApiProperty({ description: "已确认到场次数", example: 4 })
  attendedCount!: number;

  @ApiProperty({ description: "明确未到场次数", example: 1 })
  absentCount!: number;

  @ApiProperty({
    description:
      "成局次数（作为发起人且已结束的活动数）：activities WHERE hostId = me AND endsAt <= now AND status != CANCELLED",
    example: 18,
  })
  hostedCount!: number;

  @ApiProperty({
    description: "常住城市（中文名）",
    nullable: true,
    type: String,
  })
  city!: string | null;

  @ApiProperty({
    description: "常住区域（中文名）",
    nullable: true,
    type: String,
  })
  district!: string | null;

  @ApiProperty({
    description: "常住城市（行政区划代码）",
    nullable: true,
    type: String,
  })
  cityCode!: string | null;

  @ApiProperty({
    description: "常住区域（行政区划代码）",
    nullable: true,
    type: String,
  })
  districtCode!: string | null;

  @ApiProperty({ description: "偏好标签（活动类别）", type: [String] })
  preferenceTags!: string[];

  @ApiProperty({
    description: "偏好细分标签（用户真正勾的那几个）—— 回显用",
    type: [String],
  })
  preferenceSubTags!: string[];
}

/**
 * 他人档案（公开字段）。
 *
 * ⚠️ **只给这几个字段** —— 手机号、紧急联系人、偏好标签一概不给。
 * 联系方式类字段属于「本人与平台可见」，出现在这里就是越权。
 */
export class PublicProfileDto {
  @ApiProperty({ description: "用户 ID", format: "uuid" })
  id!: string;

  @ApiProperty({ description: "昵称", maxLength: 50 })
  nickname!: string;

  @ApiProperty({ description: "头像地址", nullable: true, type: String })
  avatarUrl!: string | null;

  @ApiProperty({ description: "有效信用分（0–100）", example: 62 })
  creditScore!: number;

  @ApiProperty({
    description: "评价均分（保留一位小数）；无评价时为 null",
    nullable: true,
    type: Number,
    example: 4.3,
  })
  ratingAverage!: number | null;

  @ApiProperty({ description: "评价条数", example: 5 })
  ratingCount!: number;
}

/** 评价列表（我收到的）。 */
export class ReviewListDto {
  @ApiProperty({ description: "评价列表", type: [ReviewDto] })
  items!: ReviewDto[];
}

/** 信用分变动历史。 */
export class CreditRecordListDto {
  @ApiProperty({ description: "信用分变动记录", type: [CreditRecordDto] })
  items!: CreditRecordDto[];
}

/**
 * 待评价活动列表项 —— 当前用户作为团长、活动已结束、但尚未对全部参加者完成评价。
 */
export class PendingReviewActivityDto {
  @ApiProperty({ description: "活动 ID", format: "uuid" })
  id!: string;

  @ApiProperty({ description: "活动标题" })
  title!: string;

  @ApiProperty({ description: "活动结束时间（ISO8601）" })
  endsAt!: string;

  @ApiProperty({ description: "未取消的报名者总数" })
  participantCount!: number;

  @ApiProperty({ description: "已评价的人数" })
  reviewedCount!: number;
}

/** 待评价活动列表。 */
export class PendingReviewActivityListDto {
  @ApiProperty({
    description: "待评价活动列表",
    type: [PendingReviewActivityDto],
  })
  items!: PendingReviewActivityDto[];
}

/**
 * 更新「我的偏好标签与常住区域」的请求体。
 *
 * ⚠️ **三个字段都可选；没提交的字段保持原值**（不是清空）。
 *
 * ⚠️ **偏好标签的取值校验故意放在服务层，不放在这里** ——
 * 放这里的话，非法标签会被全局校验管道拦成通用的 `VALIDATION_ERROR`，
 * 而我们想给前端一个更准的码 `PREFERENCE_TAG_INVALID`（「偏好标签不合法」）。
 * 这里只校验**形状**（字符串数组），值不合法由服务层判。
 *
 * （登录接口 `POST /auth/login/wechat` 的同一条件仍返回 `VALIDATION_ERROR` ——
 * 那是 `0004a` 已归档的行为，本次不动。）
 */
export class UpdatePreferencesDto {
  @ApiPropertyOptional({
    description: "偏好标签（活动类别）；**传空数组表示清空**，不传表示不动",
    type: [String],
    enum: [...PREFERENCE_TAGS],
    example: ["sports", "food"],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(PREFERENCE_TAGS.length)
  preferenceTags?: string[];

  @ApiPropertyOptional({
    description:
      "偏好**细分标签**（用户真正勾的那几个）—— 回显用。**给了它就以它为准**（类目由服务端推导）；不给才用 preferenceTags",
    type: [String],
    example: ["羽毛球搭子", "剧本杀/重策桌游"],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(PREFERENCE_SUB_TAGS.length)
  preferenceSubTags?: string[];

  @ApiPropertyOptional({
    description: "常住城市（行政区划代码，GB/T 2260）",
    example: "310000",
  })
  @IsOptional()
  @IsString()
  @Matches(/^\d{6}$/, { message: "常住城市必须是 6 位行政区划代码" })
  homeCityCode?: string;

  @ApiPropertyOptional({
    description: "常住区域（行政区划代码，GB/T 2260）",
    example: "310115",
  })
  @IsOptional()
  @IsString()
  @Matches(/^\d{6}$/, { message: "常住区域必须是 6 位行政区划代码" })
  homeDistrictCode?: string;
}

/** 更新后的偏好与常住区域。 */
export class PreferencesDto {
  @ApiProperty({ description: "偏好标签（活动类别）", type: [String] })
  preferenceTags!: string[];

  @ApiProperty({
    description: "偏好细分标签（用户真正勾的那几个）—— 回显用",
    type: [String],
  })
  preferenceSubTags!: string[];

  @ApiProperty({
    description: "常住城市（中文名）",
    nullable: true,
    type: String,
  })
  city!: string | null;

  @ApiProperty({
    description: "常住区域（中文名）",
    nullable: true,
    type: String,
  })
  district!: string | null;

  @ApiProperty({
    description: "常住城市（行政区划代码）",
    nullable: true,
    type: String,
  })
  cityCode!: string | null;

  @ApiProperty({
    description: "常住区域（行政区划代码）",
    nullable: true,
    type: String,
  })
  districtCode!: string | null;
}
