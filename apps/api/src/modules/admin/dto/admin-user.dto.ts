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

/**
 * 一次信用纠偏的**操作人**。
 *
 * ⚠️ **只给 ID 与昵称** —— 够认人就行，不给账号 / 手机号那些。
 */
export class AdminCreditAdjustmentOperatorDto {
  @ApiProperty({ description: "运营账号 ID" })
  id!: string;

  @ApiProperty({ description: "运营昵称", example: "林浩" })
  nickname!: string;
}

/**
 * 一条**信用纠偏记录**（运营台「事后追溯」用）。
 *
 * ⚠️ **过期与撤销的记录不删** —— 运营台要能回答
 * 「这个分为什么是这样、谁改的、什么时候失效的」，靠的就是这些行。
 */
export class AdminCreditAdjustmentDto {
  @ApiProperty({ description: "纠偏记录 ID" })
  id!: string;

  @ApiProperty({
    description: "调整时间（ISO 8601）",
    example: "2026-12-19T06:42:26.199Z",
  })
  createdAt!: string;

  @ApiProperty({
    description: "调整后的**绝对值**信用分（不是增量）",
    example: 77,
  })
  score!: number;

  @ApiProperty({
    description: "调整前的信用分；没有对应的变动记录时为 null",
    nullable: true,
    example: 88,
  })
  scoreBefore!: number | null;

  @ApiProperty({
    description:
      "调整后的信用分（人工纠偏是**绝对值**，所以与 score 相同 —— 留着是为了跟「变动前 / 变动后」的语义对齐）",
    example: 77,
  })
  scoreAfter!: number;

  @ApiProperty({
    description: "调整原因（必填，进审计）",
    example: "线下配合度高，本次活动全程到场",
  })
  reason!: string;

  @ApiProperty({
    description: "有效期截止时间（ISO 8601）",
    example: "2027-01-18T06:42:26.194Z",
  })
  expiresAt!: string;

  @ApiProperty({
    description: "撤销时间；未撤销为 null",
    nullable: true,
    example: null,
  })
  revokedAt!: string | null;

  @ApiProperty({
    description: "现在是否仍在有效期内",
    example: true,
  })
  effective!: boolean;

  @ApiProperty({
    description:
      "ACTIVE（生效中）/ EXPIRED（**已过期，已回归系统自动算分**）/ REVOKED（已撤销）",
    enum: ["ACTIVE", "EXPIRED", "REVOKED"],
    example: "ACTIVE",
  })
  status!: "ACTIVE" | "EXPIRED" | "REVOKED";

  @ApiProperty({
    type: AdminCreditAdjustmentOperatorDto,
    description: "操作人",
  })
  operator!: AdminCreditAdjustmentOperatorDto;
}

/**
 * 用户详情（B 端「详情」抽屉）—— **基础信息 + 信用纠偏记录**。
 *
 * ⚠️ **手机号仍然是掩码** —— 完整手机号要单独权限 + 审计，本期不给。
 *
 * ⚠️ **详情按需取** —— 列表接口不返回纠偏历史（列表要分页，不能拖着
 * 几十条记录跑）；打开抽屉时再按用户取。
 */
export class AdminUserDetailDto {
  @ApiProperty({ description: "用户 ID" })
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
    description: "账号状态（ACTIVE / BANNED）",
    example: "ACTIVE",
  })
  status!: string;

  @ApiProperty({
    description: "注册时间（ISO 8601）",
    example: "2026-11-01T09:00:00.000Z",
  })
  createdAt!: string;

  @ApiProperty({
    description: "**有效**信用分（人工纠偏有效期内是调整值）",
    example: 77,
  })
  creditScore!: number;

  @ApiProperty({
    description: "系统自动算出的信用分（纠偏失效后回归的就是它）",
    example: 88,
  })
  autoCreditScore!: number;

  @ApiProperty({
    type: [AdminCreditAdjustmentDto],
    description: "信用纠偏记录（新的在前；过期与撤销的也在里面）",
  })
  adjustments!: AdminCreditAdjustmentDto[];
}
