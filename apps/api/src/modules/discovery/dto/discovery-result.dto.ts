import { ApiProperty } from "@nestjs/swagger";
import { ActivityDto } from "../../activity/dto/activity.dto";

/**
 * 结构化意图（响应里透传给前端与 B 端调试台）。
 *
 * 字段与 `modules/discovery/retrieval/intent.ts` 的 `Intent` 一一对应。
 */
export class DiscoveryIntentDto {
  @ApiProperty({
    description: "识别到的活动类别（大写）",
    type: [String],
    example: ["SPORTS"],
  })
  categories!: string[];

  @ApiProperty({
    description: "多个类别之间的关系：all = 全部满足，any = 任一满足",
    enum: ["all", "any"],
    required: false,
  })
  categoryMode?: string;

  @ApiProperty({
    description: "城市行政区划代码（GB/T 2260）—— 结构过滤必选维度",
    required: false,
    example: "310000",
  })
  cityCode?: string;

  @ApiProperty({
    description: "区域行政区划代码（GB/T 2260）",
    required: false,
    example: "310115",
  })
  districtCode?: string;

  @ApiProperty({
    description: "区域中文名（展示与日志用）",
    required: false,
    example: "浦东",
  })
  district?: string;

  @ApiProperty({
    description: "预算上限（分）",
    required: false,
    example: 5000,
  })
  budgetCents?: number;

  @ApiProperty({
    description: "一天中的最早开始小时（含），0–23",
    required: false,
    example: 18,
  })
  earliestHour?: number;

  @ApiProperty({
    description: "一天中的最晚开始小时（含），0–23",
    required: false,
    example: 22,
  })
  latestHour?: number;

  @ApiProperty({
    description: "绝对日期区间起点（ISO 日期串）",
    required: false,
    example: "2026-11-21",
  })
  dateFrom?: string;

  @ApiProperty({
    description: "绝对日期区间终点（ISO 日期串）",
    required: false,
    example: "2026-11-22",
  })
  dateTo?: string;
}

/** 一条结构化匹配理由。 */
export class MatchReasonDto {
  @ApiProperty({
    description: "理由的种类 —— 前端据此选图标（位置 / 费用 / 偏好）",
    enum: ["location", "cost", "preference"],
    example: "location",
  })
  type!: string;

  @ApiProperty({
    description: "一句话理由（≤40 字）；每条都是真实字段的复述",
    example: "浦东 · 同区",
  })
  text!: string;
}

/** 匹配结果里的一个活动 = 活动本身 + 匹配分与理由。 */
export class DiscoveryItemDto extends ActivityDto {
  @ApiProperty({
    description: "匹配度 0–100（来自融合排序的归一化）",
    required: false,
  })
  matchScore?: number;

  @ApiProperty({
    description: "一句话匹配理由",
    required: false,
    example: "同在浦东的羽毛球局，时间也顺路",
  })
  matchReason?: string;

  @ApiProperty({
    description:
      "**结构化**匹配理由（位置 / 费用 / 偏好）—— 每条都是真实字段的复述，" +
      "不含公里数（PRD：理由中不出现公里数）",
    required: false,
    type: [MatchReasonDto],
  })
  matchReasons?: MatchReasonDto[];
}

/** AI 找局响应体。 */
export class DiscoveryResultDto {
  @ApiProperty({ description: "匹配到的活动", type: [DiscoveryItemDto] })
  items!: DiscoveryItemDto[];

  @ApiProperty({
    description: "结果摘要（无结果时给发局引导）",
    example: "找到 3 个适合你的局",
  })
  summary!: string;

  @ApiProperty({
    description: "true 表示走了降级路径（AI 超时或不可用）",
  })
  degraded!: boolean;

  @ApiProperty({
    description: "是否触发了冷启动排序（候选不足时的官方优先规则）",
  })
  coldStart!: boolean;

  @ApiProperty({ description: "结构化意图", type: DiscoveryIntentDto })
  intent!: DiscoveryIntentDto;
}
