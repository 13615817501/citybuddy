import { ApiProperty } from "@nestjs/swagger";

/**
 * B 端看板的**一天**（趋势图的一格，0011）。
 *
 * ⚠️ `date` 是**东八区日历日**（`YYYY-MM-DD`）—— 不是 ISO 时间戳。
 * 后端按东八区日界归并，与看板既有「今日」同一套日界；
 * 前端直接当横轴刻度用（带时刻会让两端各算一遍、差 8 小时）。
 */
export class AdminTrendPointDto {
  @ApiProperty({
    description: "东八区日历日（YYYY-MM-DD）",
    example: "2026-12-17",
  })
  date!: string;

  @ApiProperty({
    description: "当天有匹配行为的用户数（匿名匹配不算一个人，与 DAU 同口径）",
    example: 5,
  })
  matchUsers!: number;

  @ApiProperty({
    description: "当天新发布的活动数",
    example: 2,
  })
  publishedActivities!: number;
}

/** 品类分布里的一项（0011）。 */
export class AdminCategoryDistributionItemDto {
  @ApiProperty({
    description: "活动品类（枚举名）",
    example: "SPORTS",
  })
  category!: string;

  @ApiProperty({
    description: "该品类的活动数量（各项之和 = 活动总数）",
    example: 12,
  })
  count!: number;
}

/**
 * 运营看板的响应（设计稿 B02，0011）。
 *
 * ⚠️ **既有 11 个标量一个没改**，只**新增** `trend` 与 `categoryDistribution`
 * —— additive 变更，旧消费方不受影响。
 */
export class AdminDashboardDto {
  @ApiProperty({ description: "当日有匹配行为的用户数", example: 12 })
  dau!: number;

  @ApiProperty({ description: "昨日同期用户数（环比用）", example: 9 })
  dauYesterday!: number;

  @ApiProperty({ description: "今日发布活动数", example: 3 })
  publishedToday!: number;

  @ApiProperty({ description: "本周发布活动数", example: 18 })
  publishedThisWeek!: number;

  @ApiProperty({
    description: "成局率（报名 ≥3 人的活动占比，%）",
    example: 22.2,
  })
  formedRate!: number;

  @ApiProperty({ description: "官方种子局数（本周）", example: 2 })
  officialSeedCount!: number;

  @ApiProperty({ description: "AI 匹配成功率（%）", example: 92 })
  aiMatchSuccessRate!: number;

  @ApiProperty({ description: "AI 降级率（%）", example: 8 })
  aiDegradeRate!: number;

  @ApiProperty({ description: "平均延迟（毫秒）", example: 820 })
  avgLatencyMs!: number;

  @ApiProperty({ description: "待处理举报数", example: 4 })
  pendingReports!: number;

  @ApiProperty({ description: "今日信用纠偏单数", example: 1 })
  creditAdjustments!: number;

  @ApiProperty({
    type: [AdminTrendPointDto],
    description:
      "近 30 天按日趋势（**恒 30 项**，含当日；无数据的日期计 0，不缺项）",
  })
  trend!: AdminTrendPointDto[];

  @ApiProperty({
    type: [AdminCategoryDistributionItemDto],
    description: "活动按品类的数量分布（各品类数量之和 = 活动总数）",
  })
  categoryDistribution!: AdminCategoryDistributionItemDto[];
}

/**
 * 用户页顶部的统计（设计稿 B05 的前两张卡，0011）。
 *
 * ⚠️ **`averageCreditScore` 可空** —— 空库时是 `null`（**不是 0**）：
 * `null` = 算不出平均分，`0` = 平均分真的是 0。
 */
export class AdminUserStatsDto {
  @ApiProperty({ description: "注册用户总数", example: 128 })
  totalUsers!: number;

  @ApiProperty({
    description:
      "平均信用分（系统自动算分的均值，不含人工纠偏）；空库为 null（不是 0）",
    example: 72.5,
    nullable: true,
  })
  averageCreditScore!: number | null;
}
