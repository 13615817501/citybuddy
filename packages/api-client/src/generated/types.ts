/**
 * ⚠️ 生成文件 —— 请勿手工编辑。
 * 由 `pnpm codegen` 依据 openapi.json 生成。
 */

export type ActivityCategory =
  "sports" | "food" | "outdoor" | "culture" | "boardgame" | "study" | "other";

export type ActivityStatus =
  "draft" | "open" | "full" | "ongoing" | "completed" | "cancelled" | "offline";

export type FeeMode = "free" | "aa" | "fixed";

export interface ActivityDto {
  id: string;
  hostId: string;
  hostNickname: string;
  hostCreditScore: number;
  isOfficial: boolean;
  title: string;
  coverUrl: string | null;
  description: string;
  category: ActivityCategory;
  tags: string[];
  city: string;
  district: string | null;
  /** 行政区划代码（GB/T 2260）—— 结构过滤与排序用；中文名保留给展示 */
  cityCode: string | null;
  districtCode: string | null;
  address: string | null;
  latitude: number;
  longitude: number;
  scheduledAt: string;
  durationMinutes: number;
  capacity: number;
  enrolledCount: number;
  feeMode: FeeMode;
  feeCents: number | null;
  status: ActivityStatus;
  aiSummary: string | null;
  createdAt: string;
}

export interface ActivityListDto {
  items: ActivityDto[];
  page: number;
  pageSize: number;
  total?: number;
}

export interface EnrollmentDto {
  id: string;
  activityId: string;
  userId: string;
  userNickname: string;
  status: "pending" | "confirmed" | "cancelled" | "attended";
  emergencyContactName: string;
  emergencyContactPhone: string;
  agreementAcceptedAt: string;
  secretCode: { phrase: string; kind: "outfit" | "item" | "action" } | null;
  createdAt: string;
}

export interface ErrorDto {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}
