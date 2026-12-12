import { ApiProperty } from "@nestjs/swagger";

/**
 * B 端活动审核列表的**一行**（0007 + 0010a 分页改造）。
 *
 * ⚠️ **形状与 C 端的 `ActivityDto` 不同** —— 这里带 `host` 子对象与
 * `offlineReason`（强制下架原因），C 端看不到这些。
 */
export class AdminActivityDto {
  @ApiProperty({ description: "活动 ID", format: "uuid" })
  id!: string;

  @ApiProperty({ description: "活动标题" })
  title!: string;

  @ApiProperty({ description: "封面图地址；没上传过就是 null", nullable: true })
  coverUrl!: string | null;

  @ApiProperty({ description: "活动类别（库里的枚举大写）" })
  category!: string;

  @ApiProperty({ description: "活动状态", example: "OPEN" })
  status!: string;

  @ApiProperty({ description: "开始时刻（ISO 8601）" })
  scheduledAt!: string;

  @ApiProperty({ description: "招募人数", minimum: 0 })
  capacity!: number;

  @ApiProperty({ description: "已报名人数", minimum: 0 })
  enrolledCount!: number;

  @ApiProperty({ description: "费用模式：FREE / AA / FIXED" })
  feeMode!: string;

  @ApiProperty({
    description: "人均费用（分）；免费或未填为 null",
    nullable: true,
  })
  feeCents!: number | null;

  @ApiProperty({
    description: "强制下架原因；没被下架为 null",
    nullable: true,
  })
  offlineReason!: string | null;

  @ApiProperty({ description: "创建时刻（ISO 8601）" })
  createdAt!: string;

  @ApiProperty({ description: "城市；活动没填为 null", nullable: true })
  city!: string | null;

  @ApiProperty({ description: "区域；活动没填为 null", nullable: true })
  district!: string | null;

  @ApiProperty({ description: "详细地址；活动没填为 null", nullable: true })
  address!: string | null;

  @ApiProperty({ description: "是否官方活动（0007c）" })
  isOfficial!: boolean;

  @ApiProperty({ description: "发起人（团长）信息" })
  host!: {
    id: string;
    nickname: string;
    creditScore: number;
    avatarUrl: string | null;
    isOfficialHost: boolean;
  };
}

/**
 * 活动审核列表的**分页**响应。
 *
 * ⚠️ **从裸数组改成 `{ list, total }`** —— 破坏性变更（0010a）。
 * 原因：没有 `total` 就渲染不出分页器（「共 N 条」是分页器的必备信息），
 * 而此前 `take: 100` 一次性拉 —— 超过 100 条静默截断，运营以为看到了全部。
 *
 * 规范见 `harness/conventions/frontend-ui-conventions.md`「列表分页与摘要预览规范」。
 */
export class AdminActivityPageDto {
  @ApiProperty({ description: "当前页的活动", type: [AdminActivityDto] })
  list!: AdminActivityDto[];

  @ApiProperty({
    description: "**过滤后**的总条数（不是全表条数）",
    minimum: 0,
  })
  total!: number;
}
