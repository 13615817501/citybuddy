import { z } from "zod";

/** 举报对象类型。 */
export const ReportTargetType = ["activity", "user"] as const;
export type ReportTargetType = (typeof ReportTargetType)[number];

/** 举报处理状态。 */
export const ReportStatus = [
  "pending",
  "processing",
  "resolved",
  "rejected",
] as const;
export type ReportStatus = (typeof ReportStatus)[number];

export const ReportSchema = z.object({
  id: z.string().uuid(),
  reporterId: z.string().uuid(),
  targetType: z.enum(ReportTargetType),
  targetId: z.string().uuid(),
  reason: z.string().min(1).max(500),
  status: z.enum(ReportStatus).default("pending"),
  createdAt: z.string(),
});
export type Report = z.infer<typeof ReportSchema>;

/**
 * 提交举报。
 *
 * ⚠️ **原因必填**：举报是风控台账，「随手点一下」不构成线索。
 *
 * ⚠️ **`targetId` 的含义随 `targetType` 变**：活动 id 或用户 id。
 * 举报团长滥用联系方式时 `targetType` 是 `user` ——
 * 那正是「联系方式被滥用 → 举报受理 → 可封禁」这条链路需要的。
 */
export const CreateReportSchema = z.object({
  /** 被举报对象类型：活动或用户 */
  targetType: z.enum(ReportTargetType),
  /** 被举报对象 id（活动 id 或用户 id） */
  targetId: z.string().uuid(),
  /** 举报原因（1–500 字，必填） */
  reason: z.string().min(1).max(500),
});
export type CreateReport = z.infer<typeof CreateReportSchema>;

/** 敏感词库条目。 */
export const SensitiveWordSchema = z.object({
  id: z.string().uuid(),
  word: z.string().min(1).max(50),
  category: z
    .enum(["porn", "gamble", "drug", "traffic", "other"])
    .default("other"),
  enabled: z.boolean().default(true),
});
export type SensitiveWord = z.infer<typeof SensitiveWordSchema>;

/** 文本合规检测结果。 */
export const ModerationResultSchema = z.object({
  /** 是否通过 */
  passed: z.boolean(),
  /** 命中的敏感词 */
  hits: z.array(z.string()).default([]),
  /** 命中的分类 */
  categories: z.array(z.string()).default([]),
});
export type ModerationResult = z.infer<typeof ModerationResultSchema>;

/** AI 匹配日志（三路召回原始打分，供 B 端调试台查看）。 */
export const MatchLogSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid().nullable(),
  query: z.string().max(500),
  /** 意图提取结果 */
  intent: z.record(z.unknown()).default({}),
  /** 三路召回的打分：语义 / 标签 / 热度 */
  recalls: z.record(z.number()).default({}),
  engine: z.enum(["ai", "fallback"]),
  degraded: z.boolean().default(false),
  latencyMs: z.number().int().min(0),
  createdAt: z.string(),
});
export type MatchLog = z.infer<typeof MatchLogSchema>;
