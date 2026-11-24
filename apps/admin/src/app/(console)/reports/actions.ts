"use server";

import { revalidatePath } from "next/cache";
import { apiFetch } from "@/lib/api";
import { adminPaths } from "@/lib/paths";
import { requireToken } from "@/lib/session";
import { toActionResult, type ActionResult } from "@/lib/action-result";

/** 处理举报 —— **处理结果必填**（要能追查为什么这么判）。 */
export async function resolveReport(
  id: string,
  resolution: string,
): Promise<ActionResult> {
  const trimmed = resolution.trim();
  if (!trimmed) return { ok: false, message: "请填写处理结果" };

  try {
    await requireToken();
    await apiFetch(adminPaths.reportResolve(id), {
      method: "POST",
      body: JSON.stringify({ resolution: trimmed }),
    });
    revalidatePath("/reports");
    return { ok: true };
  } catch (error) {
    return toActionResult(error);
  }
}
