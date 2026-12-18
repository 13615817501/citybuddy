import { ApiProperty } from "@nestjs/swagger";

/**
 * B 端用户列表的**一行**（分页契约）。
 *
 * ⚠️ **`phone` 是掩码后的字符串**（`138****8000`）；没有手机号（微信登录）是 `-`。
 * 后端保证「有号必掩码、无号是 `-`」—— 两种形态各一种，不混用。
 */
export class AdminUserRowDto {
  @ApiProperty({
    description: "用户 ID",
    example: "3f1a2b4c-5d6e-4f70-8192-a3b4c5d6e7f8",
  })
  id!: string;

  @ApiProperty({ description: "昵称", example: "想运动的小林" })
  nickname!: string;

  @ApiProperty({
    description:
      "**掩码后**的手机号（138****8000）；没有手机号（微信登录）是 `-`",
    example: "138****8000",
  })
  phone!: string;

  @ApiProperty({
    description: "有效信用分（人工纠偏有效期内是调整值）",
    example: 65,
  })
  creditScore!: number;

  @ApiProperty({
    description: "账号状态（ACTIVE / BANNED）",
    example: "ACTIVE",
  })
  status!: string;

  @ApiProperty({
    description: "注册时间（ISO 8601）",
    example: "2026-11-01T09:00:00.000Z",
  })
  createdAt!: string;
}

/**
 * 用户列表的分页响应。
 *
 * ⚠️ **不是裸数组** —— 列表页要分页，裸数组前端只能自己切（那不是分页，
 * 也不是「总数」）。形状与活动分页（0010a）同款：`{ list, total }`。
 */
export class AdminUserPageDto {
  @ApiProperty({ type: [AdminUserRowDto], description: "当前页的用户" })
  list!: AdminUserRowDto[];

  @ApiProperty({
    description: "**过滤后**的总条数（不是全表条数）",
    example: 128,
  })
  total!: number;
}
