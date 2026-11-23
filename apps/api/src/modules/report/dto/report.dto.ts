import { ApiProperty } from "@nestjs/swagger";
import {
  IsEnum,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from "class-validator";

/** 被举报对象的类型 —— 与 `packages/shared` 的 `ReportTargetType` 对齐。 */
export enum ReportTargetTypeDto {
  ACTIVITY = "activity",
  USER = "user",
}

/**
 * 提交举报。
 *
 * ⚠️ **原因必填**：举报是风控台账，「随手点一下」不构成线索。
 *
 * ⚠️ **`targetId` 的含义随 `targetType` 变**：活动 id 或用户 id。
 * 举报团长滥用联系方式时 `targetType` 是 `user` ——
 * 那正是「联系方式被滥用 → 举报受理 → 可封禁」这条链路需要的。
 */
export class CreateReportDto {
  @ApiProperty({
    description: "被举报对象类型：活动或用户",
    enum: ReportTargetTypeDto,
    example: ReportTargetTypeDto.USER,
  })
  @IsEnum(ReportTargetTypeDto)
  targetType!: ReportTargetTypeDto;

  @ApiProperty({
    description: "被举报对象 id（活动 id 或用户 id）",
    format: "uuid",
  })
  @IsUUID()
  targetId!: string;

  @ApiProperty({
    description: "举报原因（1–500 字，必填）",
    maxLength: 500,
    example: "团长用这个号码骚扰我",
  })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}
