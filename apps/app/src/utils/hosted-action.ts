/**
 * 「我发起的」列表项的**动作位** —— **三选一**（2026-12-27 · 0019）。
 *
 * ## 为什么抽出来
 *
 * 那一行的右侧只放**一个**动作，而「放哪个」有三条互相排斥的规则
 * （已取消 ⇒ 重新发起 / 已结束 ⇒ 导出报名表 / 其它 ⇒ 取消活动）。
 * ⚠️ **顺序很要紧** —— 已取消的局**也**可能已经结束，
 * 而「重新发起」必须**优先于**「导出报名表」⇒
 * 规则写成 if/else 链时**顺序错了就是 bug**，所以抽成纯函数**并单测**。
 */

/** 那一行的动作。 */
export type HostedAction = "recreate" | "export" | "cancel" | "none";

/** 判断需要的最小字段（不绑死 `ActivityDto`，方便单测）。 */
export interface HostedActionInput {
  status: string;
  scheduledAt: string;
  durationMinutes: number;
}

/**
 * 这个活动所在那一行，该显示哪个动作。
 *
 * | 条件                       | 动作         | 为什么                                   |
 * | -------------------------- | ------------ | ---------------------------------------- |
 * | **已取消**                 | `recreate`   | 给一条「再开一场」的出路（**优先于**其它）|
 * | 已下架                     | `none`       | 运营强制下架 ⇒ 什么都不给                 |
 * | 已结束（`endsAt <= now`）  | `export`     | 导出报名表                                |
 * | 其它（未开始、未取消）     | `cancel`     | 取消活动                                  |
 *
 * ⚠️ **已取消优先于「已结束」** —— 一个上周被取消、日期已过的局，
 * 用户要的是「再开一场」，不是「导出报名表」。
 */
export function hostedActionOf(
  activity: HostedActionInput,
  now: Date = new Date(),
): HostedAction {
  // ① 已取消 ⇒ 重新发起（**最先判**）
  if (activity.status === "cancelled") return "recreate";
  // ② 已下架 ⇒ 什么都不给
  if (activity.status === "offline") return "none";
  // ③ 已结束 ⇒ 导出报名表
  const endsAt = new Date(activity.scheduledAt);
  endsAt.setMinutes(endsAt.getMinutes() + activity.durationMinutes);
  if (endsAt.getTime() <= now.getTime()) return "export";
  // ④ 其它 ⇒ 取消活动
  return "cancel";
}

/** 动作的**按钮文案**。 */
export const HOSTED_ACTION_LABELS: Record<HostedAction, string> = {
  recreate: "重新发起",
  export: "导出报名表",
  cancel: "取消活动",
  none: "",
};

/** 「重新发起」跳发局页时带的参数名（**只带活动 id**，见 design D2）。 */
export const RECREATE_FROM_PARAM = "from";
