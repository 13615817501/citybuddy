"use server";

import { revalidatePath } from "next/cache";
import { apiFetch } from "@/lib/api";
import { adminPaths } from "@/lib/paths";
import { requireToken } from "@/lib/session";
import { toActionResult, type ActionResult } from "@/lib/action-result";

/**
 * 新增敏感词 —— **重复即恢复启用**（后端 upsert 的 `update` 分支）。
 *
 * ⚠️ `category` 传**小写**（与 shared 契约一致），后端负责转成库里的枚举。
 */
export async function addSensitiveWord(
  word: string,
  category: string,
): Promise<ActionResult> {
  const trimmed = word.trim();
  if (!trimmed) return { ok: false, message: "请填写敏感词" };

  try {
    await requireToken();
    await apiFetch(adminPaths.sensitiveWords, {
      method: "POST",
      body: JSON.stringify({ word: trimmed, category }),
    });
    revalidatePath("/sensitive-words");
    return { ok: true };
  } catch (error) {
    return toActionResult(error);
  }
}

/**
 * 停用 / 启用敏感词。
 *
 * ⚠️ **软禁用** —— 停用后这个词立刻不再触发拦截，但记录还在，可以再启用回来。
 */
export async function setSensitiveWordEnabled(
  id: string,
  enabled: boolean,
): Promise<ActionResult> {
  try {
    await requireToken();
    await apiFetch(adminPaths.sensitiveWord(id), {
      method: "PATCH",
      body: JSON.stringify({ enabled }),
    });
    revalidatePath("/sensitive-words");
    return { ok: true };
  } catch (error) {
    return toActionResult(error);
  }
}
