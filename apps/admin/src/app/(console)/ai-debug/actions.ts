"use server";

import type {
  AiDebugMatchLogPage,
  AiDebugRunResponse,
} from "@citybuddy/shared";
import { apiFetch } from "@/lib/api";
import { adminPaths } from "@/lib/paths";
import { requireToken } from "@/lib/session";
import { toActionResult } from "@/lib/action-result";

/**
 * 调试台试跑的结果 —— 成功带完整明细，失败带一句人话。
 *
 * ⚠️ **不调 `revalidatePath`** —— 这是读操作，页面上的其它数据（评测快照、
 * 匹配记录）不会因为试跑而变化。试跑本身**不写任何东西**。
 */
export type RunAiDebugResult =
  { ok: true; data: AiDebugRunResponse } | { ok: false; message: string };

/**
 * 输入 Query 试跑一次。
 *
 * ⚠️ 空 query 在**前端就被拦下**（表单校验规范 §2：必填校验在提交时做），
 * 这里再挡一道 —— server action 是公开端点，不能只靠 UI。
 */
export async function runAiDebug(
  query: string,
  limit = 10,
): Promise<RunAiDebugResult> {
  const trimmed = query.trim();
  if (!trimmed) return { ok: false, message: "请填写要测试的 Query" };

  try {
    await requireToken();
    const data = await apiFetch<AiDebugRunResponse>(adminPaths.aiDebugRun, {
      method: "POST",
      body: JSON.stringify({ query: trimmed, limit }),
    });
    return { ok: true, data };
  } catch (error) {
    // 401 → toActionResult 内部直接 redirect 到登录页（会话失效）
    const result = toActionResult(error);
    return { ok: false, message: result.message ?? "试跑失败，请稍后重试" };
  }
}

/**
 * 匹配记录的**分页查询**（历史抽屉用）。
 *
 * ⚠️ **分页与搜索都在服务端** —— 匹配记录会一直增长，
 * 前端拉全量迟早卡住（那时抽屉会开不出来）。
 */
export async function loadMatchLogHistory(
  query: string,
  page: number,
  pageSize: number,
): Promise<
  { ok: true; data: AiDebugMatchLogPage } | { ok: false; message: string }
> {
  try {
    await requireToken();
    const params = new URLSearchParams({
      query: query.trim(),
      page: String(page),
      pageSize: String(pageSize),
    });
    const data = await apiFetch<AiDebugMatchLogPage>(
      `${adminPaths.aiDebugHistory}?${params.toString()}`,
    );
    return { ok: true, data };
  } catch (error) {
    const result = toActionResult(error);
    return { ok: false, message: result.message ?? "加载失败，请稍后重试" };
  }
}
