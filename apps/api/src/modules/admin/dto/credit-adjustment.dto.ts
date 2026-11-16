import { ApiProperty } from "@nestjs/swagger";
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";

/**
 * 运营调整信用分的请求体。
 *
 * ⚠️ **入参语义在 0006c 变过**：以前是 `{ delta, reason }`（增量），
 * 现在是 `{ score, reason, expiresInDays? }`（**绝对值 + 有效期**）——
 * 与主规格 T1「按调整值变更」「人工纠偏在有限期内优先」对齐。
 */
export class AdjustCreditScoreDto {
  @ApiProperty({
    description: "调整后的信用分（**绝对值**，0–100）；不是增量",
    minimum: 0,
    maximum: 100,
    example: 85,
  })
  @IsInt()
  @Min(0)
  @Max(100)
  score!: number;

  @ApiProperty({
    description: "调整原因（必填，会进信用分变动历史）",
    maxLength: 200,
    example: "线下活动配合度高，主动协助了场地清理",
  })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  reason!: string;

  @ApiProperty({
    description: "人工纠偏的有效期天数（默认 30 天）；过期后自动回归自动算分",
    required: false,
    minimum: 1,
    maximum: 365,
    example: 30,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  expiresInDays?: number;
}
