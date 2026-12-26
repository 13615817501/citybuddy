/**
 * 报名状态的中文名 —— **前端唯一的一份**。
 *
 * ⚠️ **为什么单独一张表**：
 * 报名状态是**英文枚举**（`pending` / `confirmed` / `cancelled` / `attended`），
 * 界面上要中文。页面里**不许散写**状态文案 —— 两处映射表会漂
 * （与 `activity-status.ts` 是同一条理由）。
 *
 * ⚠️ **后端枚举是数据、文案是呈现** —— 文案属于前端，
 * 不进共享包（design.md D3）。
 *
 * ⚠️ **只有后端定义过的状态才在这里**：
 * 认不出来的一律「状态未知」（不猜）。
 */
export const ENROLLMENT_STATUS_LABELS: Record<string, string> = {
  /** 已报名，等团长确认 */
  pending: "待确认",
  /** 团长已确认 */
  confirmed: "已确认",
  /** 已取消 */
  cancelled: "已取消",
  /** 已参加 —— 活动结束后团长评价时写入 */
  attended: "已参加",
};

/** 报名状态的中文表述 —— 认不出来的状态一律「状态未知」（不猜）。 */
export function enrollmentStatusLabel(
  status: string | undefined | null,
): string {
  if (!status) return "状态未知";
  return ENROLLMENT_STATUS_LABELS[status] ?? "状态未知";
}
