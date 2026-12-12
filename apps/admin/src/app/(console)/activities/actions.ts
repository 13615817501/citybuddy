"use server";

import { revalidatePath } from "next/cache";
import { apiFetch } from "@/lib/api";
import { adminPaths } from "@/lib/paths";
import { requireToken } from "@/lib/session";
import { toActionResult, type ActionResult } from "@/lib/action-result";

/**
 * 强制下架活动 —— **必须填原因**（下架原因要能被追查）。
 */
export async function offlineActivity(
  id: string,
  reason: string,
): Promise<ActionResult> {
  const trimmed = reason.trim();
  if (!trimmed) return { ok: false, message: "请填写下架原因" };

  try {
    await requireToken();
    await apiFetch(adminPaths.activityOffline(id), {
      method: "POST",
      body: JSON.stringify({ reason: trimmed }),
    });
    revalidatePath("/activities");
    return { ok: true };
  } catch (error) {
    return toActionResult(error);
  }
}

/**
 * **恢复上架**（0010a）—— 把被强制下架的活动放回「报名中」。
 *
 * ⚠️ 不需要二次确认：**恢复**不是不可逆操作（再下一次架就是），
 * 而确认弹窗是给不可逆操作用的（见 `harness/conventions/frontend-ui-conventions.md`
 * 「弹窗使用时机」：能不能撤销 + 会不会影响别人，两个都否就直接执行）。
 */
export async function restoreActivity(id: string): Promise<ActionResult> {
  try {
    await requireToken();
    await apiFetch(adminPaths.activityRestore(id), { method: "POST" });
    revalidatePath("/activities");
    return { ok: true };
  } catch (error) {
    return toActionResult(error);
  }
}
