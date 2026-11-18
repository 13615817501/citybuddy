/**
 * 意图回显 —— 把后端识别出的检索条件渲染成面向用户的中文条件标记。
 *
 * ⚠️ **只渲染后端给了的维度**。
 *
 * 设计稿 C03 的胶囊画了 5 个维度（类别 / 时段 / 地点 / 预算 / **难度**），
 * 但 `DiscoveryIntentDto` 里**只有 4 个有数据**：
 * `categories` / `earliestHour`+`latestHour` / `district` / `budgetCents`。
 * **「难度」没有数据来源** → 不渲染（详见 design.md D2/D5）。
 *
 * 同样地：后端没识别到的维度**不占位**（不显示「预算 ¥0」这种假标记）。
 */
import type { DiscoveryIntentDto } from "@citybuddy/api-client";
import { categoryLabel } from "@/constants/activity-categories";

/** 一个条件标记。 */
export interface IntentChip {
  /** 稳定 key（渲染列表用） */
  key: string;
  /** 维度名（「类别」「时段」「地点」「预算」） */
  dimension: string;
  /** 维度上的取值（中文） */
  value: string;
}

/** 小时 → 时段词。 */
function hourWord(hour: number): string {
  if (hour < 6) return "凌晨";
  if (hour < 12) return "上午";
  if (hour < 14) return "中午";
  if (hour < 18) return "下午";
  if (hour < 22) return "晚上";
  return "夜里";
}

/**
 * 时段的中文表述。
 *
 * ⚠️ 契约里的时间是**一天中的小时**（0–23），不是绝对时刻 ——
 * 「下午」说的是「下午开始」，与「这周六还是下周六」无关（见后端 `Intent` 的注释）。
 *
 * @returns 没有时间信息时返回 `null`（**不渲染这个维度**）
 */
export function periodLabel(
  earliestHour: number | undefined,
  latestHour: number | undefined,
): string | null {
  const words: string[] = [];
  if (typeof earliestHour === "number") {
    words.push(hourWord(earliestHour));
  }
  if (typeof latestHour === "number") {
    words.push(hourWord(latestHour));
  }
  if (words.length === 0) return null;
  // 同一个词出现两次（「下午」+「下午」）→ 只留一个
  const unique = words.filter((word, index) => words.indexOf(word) === index);
  return unique.join("到");
}

/**
 * 预算的中文表述。
 *
 * ⚠️ `budgetCents` 是**硬上限**（后端只认「以内 / 不超过 / 封顶」），
 * 所以表述是「≤¥50」而不是「约 ¥50」。
 */
export function budgetLabel(budgetCents: number | undefined): string | null {
  if (typeof budgetCents !== "number") return null;
  if (budgetCents <= 0) return "免费";
  return `≤¥${Math.round(budgetCents / 100)}`;
}

/**
 * 把后端的意图渲染成条件标记列表。
 *
 * @returns 没有识别到任何维度时返回**空数组**（页面据此不显示这一块）
 */
export function intentChips(
  intent: DiscoveryIntentDto | null | undefined,
): IntentChip[] {
  if (!intent) return [];
  const chips: IntentChip[] = [];

  const categories = (intent.categories ?? [])
    .map((category) => categoryLabel(category))
    .filter((label, index, all) => all.indexOf(label) === index);
  if (categories.length > 0) {
    chips.push({
      key: "category",
      dimension: "类别",
      value: categories.join("、"),
    });
  }

  const period = periodLabel(intent.earliestHour, intent.latestHour);
  if (period) {
    chips.push({ key: "period", dimension: "时段", value: period });
  }

  const district = intent.district?.trim();
  if (district) {
    chips.push({ key: "place", dimension: "地点", value: district });
  }

  const budget = budgetLabel(intent.budgetCents);
  if (budget) {
    chips.push({ key: "budget", dimension: "预算", value: budget });
  }

  return chips;
}
