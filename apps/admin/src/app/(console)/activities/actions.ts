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
