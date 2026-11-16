import { ApiProperty } from "@nestjs/swagger";
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";

/** 提交评价的请求体。 */
export class SubmitReviewDto {
  @ApiProperty({
    description: "评分 1–5 星；确认到场时必填，标记未到场时不能填",
    required: false,
    nullable: true,
    type: Number,
    minimum: 1,
    maximum: 5,
    example: 5,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  rating?: number | null;

  @ApiProperty({
    description: "短评，可选（≤200 字）；只在给出的人与收到的人两端可见",
    required: false,
    nullable: true,
    maxLength: 200,
    example: "很守时，玩得也开心",
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  comment?: string | null;

  @ApiProperty({
    description:
      "是否到场，默认 true；为 false 表示「标记未到场」（不计入评价条数，但计入履约率）",
    required: false,
    example: true,
  })
  @IsOptional()
  @IsBoolean()
  attended?: boolean;
}

/** 评价（响应体）。 */
export class ReviewDto {
  @ApiProperty({ description: "评价记录 ID", format: "uuid" })
  id!: string;

  @ApiProperty({ description: "活动 ID", format: "uuid" })
  activityId!: string;

  @ApiProperty({ description: "活动标题" })
  activityTitle!: string;

  @ApiProperty({ description: "评价人（团长）的昵称" })
  reviewerNickname!: string;

  @ApiProperty({ description: "被评价人 ID", format: "uuid" })
  revieweeId!: string;

  @ApiProperty({ description: "被评价人（参加者）的昵称" })
  revieweeNickname!: string;

  @ApiProperty({
    description: "评分 1–5 星；标记「未到场」时为 null",
    nullable: true,
    type: Number,
    example: 5,
  })
  rating!: number | null;

  @ApiProperty({
    description: "短评，可选",
    nullable: true,
    type: String,
    example: "很守时，玩得也开心",
  })
  comment!: string | null;

  @ApiProperty({ description: "是否到场（履约率的输入）" })
  attended!: boolean;

  @ApiProperty({ description: "评价时间" })
  createdAt!: string;
}

/** 信用分变动记录（响应体）。 */
export class CreditRecordDto {
  @ApiProperty({ description: "变动记录 ID", format: "uuid" })
  id!: string;

  @ApiProperty({ description: "用户 ID", format: "uuid" })
  userId!: string;

  @ApiProperty({ description: "变动值（正负都记）", example: -8 })
  delta!: number;

  @ApiProperty({ description: "变动前的信用分", example: 62 })
  scoreBefore!: number;

  @ApiProperty({ description: "变动后的信用分", example: 54 })
  scoreAfter!: number;

  @ApiProperty({
    description: "变动来源：auto = 自动重算；manual = 人工调整",
    enum: ["auto", "manual"],
  })
  source!: string;

  @ApiProperty({ description: "变动原因" })
  reason!: string;

  @ApiProperty({
    description: "人工调整的到期时刻（自动重算为空）",
    nullable: true,
    type: String,
  })
  expiresAt!: string | null;

  @ApiProperty({ description: "发生时间" })
  createdAt!: string;
}
