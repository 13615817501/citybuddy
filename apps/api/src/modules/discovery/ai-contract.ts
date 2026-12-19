/**
 * AI 微服务的服务间契约。
 *
 * 字段是 **snake_case** —— 唯一定义源在 `apps/ai-service` 的 Pydantic 模型
 * （`app/schemas/intent.py` / `app/schemas/reason.py`）。
 *
 * 跨进程 HTTP 契约不在 `packages/shared` 的管辖范围内（那里管的是跨端），
 * 所以适配就发生在这里 —— 而且必须是**显式**的一层：
 *
 *   AI 服务返回什么形状 → 本文件解析并落到 API 内部的 `Intent` 形状
 *
 * 为什么不能靠隐式约定：两端形状漂移时的症状是**静默失效** ——
 * 预算被丢掉、时段被丢掉、理由全部为空，但没有任何报错，
 * 接口照样返回 200、结果看着「只是没那么准」。这类 bug 只能靠显式解析挡。
 *
 * 所以本文件的原则是：**缺字段就抛错，不静默丢字段**。
 * Pydantic 的响应模型保证字段恒在（默认值也会被序列化），
 * 少字段只可能是契约漂移 —— 那必须炸，不能装作没事。
 */

import {
  DEFAULT_CITY_CODE,
  districtCodeOfInCity,
} from "../../common/geo/districts";
import type { Intent } from "./retrieval/intent";

/** AI 服务返回的意图（snake_case）。 */
export interface AiIntent {
  /** 活动类别（小写，与库里的枚举大写相反）。 */
  categories: string[];
  /** 类别之间的关系：all = 每个都要满足，any = 任一满足。 */
  category_mode: "all" | "any";
  district: string | null;
  /** 预算硬上限（分）。 */
  budget_cents: number | null;
  /** 一天中的最早开始小时（0–23）。 */
  earliest_hour: number | null;
  /** 一天中的最晚开始小时（0–23）。 */
  latest_hour: number | null;
}

/** AI 服务返回的意图提取响应。 */
export interface AiIntentResponse {
  intent: AiIntent;
  /** 结果来自模型还是规则降级。 */
  source: "llm" | "rules";
  degraded: boolean;
}

/** 单条匹配理由。 */
export interface AiReason {
  activity_id: string;
  reason: string;
}

/**
 * AI 服务返回的理由生成响应。
 *
 * `reasons` 是**数组**，不是 map —— 一条理由对应一个候选活动，
 * 数组才能表达「模型漏给了哪几个候选」。
 */
export interface AiReasonResponse {
  reasons: AiReason[];
  summary: string;
  degraded: boolean;
}

/** AI 服务返回的向量化响应。`dim` 必须与数据库 `vector(N)` 列一致。 */
export interface AiEmbeddingResponse {
  vectors: number[][];
  dim: number;
  model: string;
}

// ---------------------------------------------------------------- 解析

/** 意图响应里必须存在的字段。 */
const INTENT_RESPONSE_FIELDS = ["intent", "source", "degraded"] as const;
/** 意图体里必须存在的字段。 */
const INTENT_FIELDS = [
  "categories",
  "category_mode",
  "district",
  "budget_cents",
  "earliest_hour",
  "latest_hour",
] as const;
/** 理由响应里必须存在的字段。 */
const REASON_RESPONSE_FIELDS = ["reasons", "summary", "degraded"] as const;
/** 向量响应里必须存在的字段。 */
const EMBEDDING_RESPONSE_FIELDS = ["vectors", "dim", "model"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 少字段就抛错 —— 契约漂移必须炸，不能装作字段是空的。 */
function requireFields(
  raw: Record<string, unknown>,
  fields: readonly string[],
  context: string,
): void {
  const missing = fields.filter((field) => !(field in raw));
  if (missing.length > 0) {
    throw new Error(`${context} 缺少字段: ${missing.join(", ")}`);
  }
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function asNullableNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asNullableString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * 解析意图提取响应。
 *
 * 结构不合法就抛错 —— 调用方据此降级到规则版，
 * 而不是拿着半截数据继续跑（那样会静默丢字段）。
 */
export function parseAiIntentResponse(payload: unknown): AiIntentResponse {
  if (!isRecord(payload)) {
    throw new Error("ai-service 意图响应不是对象");
  }
  requireFields(payload, INTENT_RESPONSE_FIELDS, "ai-service 意图响应");

  const raw = payload.intent;
  if (!isRecord(raw)) {
    throw new Error("ai-service 意图响应里的 intent 不是对象");
  }
  requireFields(raw, INTENT_FIELDS, "ai-service 意图响应");

  return {
    intent: {
      categories: asStringArray(raw.categories),
      category_mode: raw.category_mode === "any" ? "any" : "all",
      district: asNullableString(raw.district),
      budget_cents: asNullableNumber(raw.budget_cents),
      earliest_hour: asNullableNumber(raw.earliest_hour),
      latest_hour: asNullableNumber(raw.latest_hour),
    },
    source: payload.source === "rules" ? "rules" : "llm",
    degraded: payload.degraded === true,
  };
}

/**
 * 解析理由生成响应。
 *
 * 单条理由字段不对就跳过那一条，不让一条脏数据毁掉整批理由。
 */
export function parseAiReasonResponse(payload: unknown): AiReasonResponse {
  if (!isRecord(payload)) {
    throw new Error("ai-service 理由响应不是对象");
  }
  requireFields(payload, REASON_RESPONSE_FIELDS, "ai-service 理由响应");

  const reasons: AiReason[] = [];
  const raw = payload.reasons;
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!isRecord(item)) continue;
      const activityId = item.activity_id;
      const reason = item.reason;
      if (typeof activityId !== "string" || typeof reason !== "string")
        continue;
      reasons.push({ activity_id: activityId, reason });
    }
  }
  return {
    reasons,
    summary: typeof payload.summary === "string" ? payload.summary : "",
    degraded: payload.degraded === true,
  };
}

/**
 * 解析向量化响应。
 *
 * 单个向量里出现非数字就丢弃那一个 —— 稠密通道少一路只是召回变差，
 * 不该让整个查询降级。
 */
export function parseAiEmbeddingResponse(
  payload: unknown,
): AiEmbeddingResponse {
  if (!isRecord(payload)) {
    throw new Error("ai-service 向量响应不是对象");
  }
  requireFields(payload, EMBEDDING_RESPONSE_FIELDS, "ai-service 向量响应");

  const vectors: number[][] = [];
  const raw = payload.vectors;
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!Array.isArray(item)) continue;
      vectors.push(
        item.filter(
          (n): n is number => typeof n === "number" && Number.isFinite(n),
        ),
      );
    }
  }
  return {
    vectors,
    dim: typeof payload.dim === "number" ? payload.dim : 0,
    model: typeof payload.model === "string" ? payload.model : "",
  };
}

// ---------------------------------------------------------------- 映射

/**
 * AI 意图 → API 内部的 `Intent`。
 *
 * 类别统一转大写：库里的 `category` 是大写枚举（SPORTS/FOOD/…），
 * AI 服务给的是小写（sports/food/…）。
 *
 * 行政区划做一次「名称 → 编码」转换：AI 服务给的是中文名
 * （它的区域识别靠中文名做子串匹配），而结构过滤要比的是编码。
 * 查不到字典就**丢弃该区约束**（只按城市过滤）——
 * 拿自由文本去比对库里会静默漏配。调用方据此记一条告警。
 *
 * ## ⚠️ 区名解析**限定在该城市内**（0012）
 *
 * 上海有「浦东滨江」「徐汇滨江」（地名），杭州有**行政区「滨江」（330108）**。
 * 若按名字全局解析，AI 返回「滨江」会被解析成杭州滨江，
 * 而用户的 `cityCode` 仍是上海 ⇒ **上海的活动被全部滤掉**。
 *
 * 因此这里用 {@link districtCodeOfInCity} —— 与规则路径
 * （`intent.ts` 的 `extractIntentByRules`）**共用同一个函数**。
 * 两者若各写一份，用户会看到「AI 能识别、规则版识别不了」的诡异差异
 * （规则版是 AI 挂掉时的降级路径）。
 */
export function toIntent(
  ai: AiIntent,
  defaultCityCode: string = DEFAULT_CITY_CODE,
): Intent {
  const intent: Intent = {
    categories: ai.categories.map((category) => category.toUpperCase()),
    categoryMode: ai.category_mode,
    // 城市是必选维度：识别不到就回落默认城市，不留「城市为空 → 不过滤」的漏配
    cityCode: defaultCityCode,
  };
  if (ai.district) {
    const code = districtCodeOfInCity(ai.district, defaultCityCode);
    if (code) {
      intent.district = ai.district;
      intent.districtCode = code;
    }
  }
  if (ai.budget_cents !== null) intent.budgetCents = ai.budget_cents;
  if (ai.earliest_hour !== null) intent.earliestHour = ai.earliest_hour;
  if (ai.latest_hour !== null) intent.latestHour = ai.latest_hour;
  return intent;
}

/**
 * 理由数组 → `activityId -> 理由` 的 map。
 *
 * 不在候选白名单里的理由直接丢弃 —— 候选白名单由 AI 服务侧执行一次，
 * 这边再兜一层（幻觉防护：理由只能描述候选内的活动）。
 */
export function toReasonMap(
  reasons: AiReason[],
  allowed: Set<string>,
): { reasons: Record<string, string>; unknownIds: string[] } {
  const map: Record<string, string> = {};
  const unknownIds: string[] = [];
  for (const item of reasons) {
    if (!allowed.has(item.activity_id)) {
      unknownIds.push(item.activity_id);
      continue;
    }
    map[item.activity_id] = item.reason;
  }
  return { reasons: map, unknownIds };
}
