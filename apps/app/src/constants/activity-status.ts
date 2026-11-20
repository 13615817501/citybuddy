/**
 * 活动状态的中文名 —— **前端唯一的一份**。
 *
 * ⚠️ **为什么单独一张表**：
 * `ActivityDto.status` 是**英文枚举**（`draft` / `open` / `full` / `ongoing` /
 * `completed` / `cancelled` / `offline`），界面上要中文。
 * 页面里**不许散写**状态文案 —— 两处映射表会漂
 * （`0006c` 的「别把报名数写成报名条数」是同一类教训）。
 *
 * ⚠️ **只有后端定义过的状态才在这里**：
 * 后端 `deriveActivityStatus` 只产出这 7 个值，认不出来的一律「状态未知」。
 *
 * ⚠️ **不显示档位形容词**（例：「履约极好」）：
 * 后端**没有定义**信用分的档位 —— 前端自己定「90 分以上 = 履约极好」等于
 * **替业务定义了分数的含义**，阈值一旦与后端口径分叉，界面上就会出现一个
 * 「看起来有依据、其实没有」的判断（见 design.md D2.3）。
 */
export const ACTIVITY_STATUS_LABELS: Record<string, string> = {
  /** 草稿 —— 库里可存，列表过滤掉了它，详情可能查到 */
  draft: "尚未发布",
  /** 开放报名中 */
  open: "报名中",
  /** 名额已满 —— 仍在广场列表里，但不能再报名 */
  full: "名额已满",
  /** 进行中 —— **不落库**，后端按开始时刻在读取时算出来 */
  ongoing: "进行中",
  /** 已结束 —— **不落库**，后端按结束时刻在读取时算出来 */
  completed: "已结束",
  /** 已取消 —— 团长取消后落库，优先于时间判定 */
  cancelled: "已取消",
  /** 已下架 —— 运营强制下架，同样优先于时间判定 */
  offline: "已下架",
};

/** 状态的中文表述 —— 认不出来的状态一律「状态未知」（不猜）。 */
export function activityStatusLabel(status: string | undefined | null): string {
  if (!status) return "状态未知";
  return ACTIVITY_STATUS_LABELS[status] ?? "状态未知";
}
