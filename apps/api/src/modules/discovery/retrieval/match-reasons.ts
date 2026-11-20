/**
 * **结构化匹配理由** —— 把「为什么推荐这个局」拆成几条**可追溯的事实**。
 *
 * ⚠️ **为什么在 API 侧拼，而不是让 AI 生成**：
 *   · AI 服务只给**一句** `matchReason`（≤ 40 字）；
 *     而设计稿 C03 的理由区是**多行**（位置 / 费用 / 偏好）；
 *   · 这几条**全是真实字段的复述**（区域、费用、标签 ∩ 偏好），
 *     **不是 AI 的判断** → 不涉及幻觉，也**不依赖 AI 服务**
 *     （它现在处于降级态，理由走规则文案）；
 *   · PRD 明确「**理由中不出现公里数**」→ **不拼距离**。
 *
 * ⚠️ **每条 ≤ 40 个中文字符** —— 与 AI 理由的约束一致（`generate-reason.md`）。
 */

/** 理由的种类 —— 前端据此选图标。 */
export type MatchReasonType = "location" | "cost" | "preference";

export interface MatchReason {
  type: MatchReasonType;
  /** 一句话（≤ 40 字） */
  text: string;
}

/** 理由里用到的活动字段（只取需要的，别把整行传进来）。 */
export interface ReasonActivity {
  city: string;
  district: string | null;
  address: string | null;
  category: string;
  description: string;
  feeMode: string;
  feeCents: number | null;
  tags: string[];
}

/** 理由里用到的意图字段。 */
export interface ReasonIntent {
  /** 用户关注的区域中文名 */
  district?: string;
  /** 用户给的预算（分） */
  budgetCents?: number;
}

/** 一条理由最多几个字（与 AI 理由的约束一致）。 */
const MAX_LEN = 40;

/** 超过上限就**整条不给**（不静默截断成半句话）。 */
function clip(text: string): string {
  return text.length > MAX_LEN ? "" : text;
}

/**
 * 拼出这个活动的结构化匹配理由。
 *
 * ⚠️ **没有对应数据的行就不给**（不编）：
 * 没有区域 → 不给位置行；没有金额 → 不给费用行；没有标签 → 不给偏好行。
 *
 * ⚠️ **「偏好吻合」怎么判才不是瞎猜**：
 * 用户的偏好细分标签是**固定的 13 个**（`羽毛球搭子` / `新手包容/友好` / `AA制透明` …），
 * 而活动的 `tags` 是**用户自由填的**（`羽毛球` / `新手` / `周末` …），
 * → **两边做字符串精确相等，几乎永远落空**（「新手包容/友好」≠「新手」）。
 *
 * 所以只用**能精确判定**的三种：
 *   ① **类目吻合** —— 活动的类目 ∈ 用户偏好的类目（同一套枚举，可靠）；
 *   ② **新手包容/友好** —— 用户的非类别偏好里有它，且活动的标签或说明里出现「新手」；
 *   ③ **AA制透明** —— 用户的非类别偏好里有它，且活动的费用模式是 AA。
 * ⚠️ **类目那一条不带类目名** —— 类目的中文名映射表在**前端**
 * （`constants/activity-categories.ts`），后端再写一份就是**两份映射表会漂**。
 */
export function buildMatchReasons(input: {
  activity: ReasonActivity;
  intent?: ReasonIntent;
  /** 用户的偏好细分标签（账号上真实勾选的那些） */
  preferenceSubTags?: string[];
  /** 用户的偏好类目（由细分标签推导并存库） */
  preferenceTags?: string[];
}): MatchReason[] {
  const { activity, intent, preferenceSubTags, preferenceTags } = input;
  const reasons: MatchReason[] = [];

  const push = (type: MatchReasonType, text: string) => {
    const clipped = clip(text);
    if (clipped) reasons.push({ type, text: clipped });
  };

  // ---- 📍 位置：**区域**，不是距离（PRD：「理由中不出现公里数」）
  const district = activity.district?.trim() ?? "";
  const address = activity.address?.trim() ?? "";
  const wanted = intent?.district?.trim() ?? "";
  if (district && wanted) {
    const same = district === wanted;
    push("location", same ? district + " · 同区" : district + " · 另一个区");
  } else if (district) {
    push("location", district);
  } else if (address) {
    push("location", address);
  } else if (activity.city) {
    push("location", activity.city);
  }

  // ---- 💰 费用：金额 + 与用户预算的比较
  if (activity.feeMode === "FREE" || activity.feeCents === null) {
    push("cost", "免费");
  } else {
    const amount = "¥" + Math.round(activity.feeCents / 100);
    const budget = intent?.budgetCents;
    if (typeof budget === "number" && budget > 0) {
      const budgetText = "¥" + Math.round(budget / 100);
      push(
        "cost",
        activity.feeCents <= budget
          ? "人均约 " + amount + "，在你的 " + budgetText + " 预算内"
          : "人均约 " + amount + "，高于你设的 " + budgetText + " 预算",
      );
    } else {
      push("cost", "人均约 " + amount);
    }
  }

  // ---- 🏸 偏好：只说**能精确判定**的
  const subs = (preferenceSubTags ?? []).map((t) => t.trim()).filter(Boolean);
  const tags = (activity.tags ?? []).map((t) => t.trim()).filter(Boolean);
  const description = activity.description ?? "";

  const newbieFriendly =
    subs.includes("新手包容/友好") &&
    (tags.some((t) => t.includes("新手")) || description.includes("新手"));
  const aaTransparent = subs.includes("AA制透明") && activity.feeMode === "AA";
  const prefCategories = (preferenceTags ?? [])
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  const categoryHit = prefCategories.includes(
    activity.category.trim().toLowerCase(),
  );

  if (newbieFriendly) {
    push("preference", "对新手友好");
  } else if (aaTransparent) {
    push("preference", "AA制，费用透明");
  } else if (categoryHit) {
    // ⚠️ **不带类目名** —— 中文映射表在前端，后端再写一份就会漂
    push("preference", "这类活动你常找");
  } else if (tags.length > 0) {
    push("preference", "活动标签：" + tags.slice(0, 3).join(" · "));
  }

  return reasons;
}
