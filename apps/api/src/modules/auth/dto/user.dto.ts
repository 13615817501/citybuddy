import { ApiProperty } from "@nestjs/swagger";

/**
 * 用户资料（响应体）。
 *
 * **与 `packages/shared` 的 `UserSchema` 逐字段对应** ——
 * 有单测断言两者的字段集合一致（见 `test/auth.service.spec.ts`）。
 * 这份 DTO 是给 Swagger 与 `packages/api-client` 用的，
 * shared 的 Zod schema 是给跨端类型用的 —— 两边都要，但必须同源。
 */
export class UserProfileDto {
  @ApiProperty({ description: "用户 ID", format: "uuid" })
  id!: string;

  @ApiProperty({ description: "昵称", maxLength: 50 })
  nickname!: string;

  @ApiProperty({
    description: "头像地址",
    nullable: true,
    type: String,
  })
  avatarUrl!: string | null;

  @ApiProperty({ description: "信用分（展示用，0–100，越高越可信）" })
  creditScore!: number;

  @ApiProperty({
    description: "账号状态",
    enum: ["active", "banned", "inactive"],
  })
  status!: string;

  @ApiProperty({
    description: "用户角色",
    type: [String],
    example: ["member"],
  })
  roles!: string[];

  @ApiProperty({
    description: "偏好标签（活动类别）",
    type: [String],
    example: ["sports", "food"],
  })
  preferenceTags!: string[];

  @ApiProperty({
    description: "偏好细分标签（用户真正勾的那几个）—— 回显用；类目由它推导",
    type: [String],
    example: ["羽毛球搭子", "剧本杀/重策桌游"],
  })
  preferenceSubTags!: string[];

  @ApiProperty({
    description: "常住城市（中文名，展示用）",
    nullable: true,
    type: String,
  })
  city!: string | null;

  @ApiProperty({
    description: "常住区域（中文名，展示用）",
    nullable: true,
    type: String,
  })
  district!: string | null;

  @ApiProperty({
    description: "常住城市（行政区划代码，GB/T 2260）",
    nullable: true,
    type: String,
    example: "310000",
  })
  cityCode!: string | null;

  @ApiProperty({
    description: "常住区域（行政区划代码，GB/T 2260）",
    nullable: true,
    type: String,
    example: "310115",
  })
  districtCode!: string | null;
}
