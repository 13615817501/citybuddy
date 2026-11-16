import { ApiProperty } from "@nestjs/swagger";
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
