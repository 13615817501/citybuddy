import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsBoolean,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";

export class CreateEnrollmentDto {
  @ApiPropertyOptional({
    maxLength: 30,
    description:
      "紧急联系人姓名 —— **可省略**，省略时复用账号上已保存的紧急联系人（都省且从未存过才拒绝）",
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  emergencyContactName?: string;

  @ApiPropertyOptional({
    maxLength: 20,
    description:
      "紧急联系人电话（加密存储）—— **可省略**，语义同紧急联系人姓名；⚠️ 只给一个不成立",
  })
  @IsOptional()
  @IsString()
  @MinLength(6)
  @MaxLength(20)
  emergencyContactPhone?: string;

  @ApiProperty({
    description: "必须为 true —— 未勾选《线下活动安全免责协议》不得报名",
  })
  @IsBoolean()
  agreementAccepted!: boolean;
}

/** 入场暗号（响应体）。 */
export class SecretCodeDto {
  @ApiProperty({ description: "暗号短语", example: "红色外套" })
  phrase!: string;

  @ApiProperty({
    description: "暗号类型",
    enum: ["outfit", "item", "action"],
  })
  kind!: string;
}

/**
 * 报名记录响应体。
 *
 * **类名必须叫 `EnrollmentDto`** —— 见 `activity.dto.ts` 里 `ActivityDto` 的同一条理由。
 */
export class EnrollmentDto {
  @ApiProperty({ description: "报名记录 ID", format: "uuid" })
  id!: string;

  @ApiProperty({ description: "活动 ID", format: "uuid" })
  activityId!: string;

  @ApiProperty({ description: "报名人 ID", format: "uuid" })
  userId!: string;

  @ApiProperty({ description: "报名人昵称" })
  userNickname!: string;

  @ApiProperty({
    description: "报名状态",
    enum: ["pending", "confirmed", "cancelled", "attended"],
  })
  status!: string;

  @ApiProperty({
    description:
      "紧急联系人姓名 —— **仅本人视角可见**，其它视角为 null（紧急联系人只对本人与平台可见）",
    nullable: true,
  })
  emergencyContactName!: string | null;

  @ApiProperty({
    description: "紧急联系人电话 —— **永远返回掩码**，不返回明文",
    example: "******",
  })
  emergencyContactPhone!: string;

  @ApiProperty({ description: "勾选免责协议的时间（ISO8601）" })
  agreementAcceptedAt!: string;

  @ApiProperty({
    description: "入场暗号（平台不索取微信号，线下靠暗号相认）",
    nullable: true,
    type: SecretCodeDto,
  })
  secretCode!: SecretCodeDto | null;

  @ApiProperty({ description: "创建时间（ISO8601）" })
  createdAt!: string;
}

/**
 * 报名人名单项 —— 活动详情页的「已报名搭子头像」。
 *
 * ⚠️ **刻意不含**紧急联系人姓名 / 电话与入场暗号：
 * - 紧急联系人只对本人与平台可见（PRD 硬约束）；
 * - 入场暗号是**本人可见**的（`GET /enrollments/{id}/secret-code` 有越权守卫）。
 *
 * 名单是给多方看的对象，联系方式不该挂在它上面 —— 不是「记得别带出去」，
 * 而是**结构上就装不下**。
 *
 * **类名必须叫 `ActivityParticipantDto`** —— api-client 的生成器拿 schema 名当类型名。
 */
export class ActivityParticipantDto {
  @ApiProperty({ description: "报名人 ID", format: "uuid" })
  userId!: string;

  @ApiProperty({ description: "报名人昵称" })
  userNickname!: string;

  @ApiProperty({
    description: "报名人头像 —— 没有上传过就是 null",
    nullable: true,
    type: String,
  })
  userAvatarUrl!: string | null;

  @ApiProperty({ description: "报名人的有效信用分（0–100）" })
  creditScore!: number;

  @ApiProperty({
    description:
      "报名人的偏好细分标签（界面显示成「信用94 · 新手友好」那一类）",
    type: [String],
  })
  preferenceSubTags!: string[];

  @ApiProperty({
    description: "报名状态",
    enum: ["pending", "confirmed", "cancelled", "attended"],
  })
  status!: string;

  @ApiProperty({ description: "报名时间（ISO8601）" })
  createdAt!: string;
}
