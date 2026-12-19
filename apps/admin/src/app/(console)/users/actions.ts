"use server";

import { revalidatePath } from "next/cache";
import type { AdminUserDetail } from "@citybuddy/shared";
import { apiFetch } from "@/lib/api";
import { adminPaths } from "@/lib/paths";
import { requireToken } from "@/lib/session";
import { toActionResult, type ActionResult } from "@/lib/action-result";

/**
 * 封禁用户。
 *
 * ⚠️ `until` 可选 —— 不填就是**永久封禁**（`bannedUntil = null`）。
 */
export async function banUser(
  id: string,
  until?: string,
): Promise<ActionResult> {
  try {
    await requireToken();
    await apiFetch(adminPaths.userBan(id), {
      method: "POST",
      body: JSON.stringify(until ? { until } : {}),
    });
    revalidatePath("/users");
    return { ok: true };
  } catch (error) {
    return toActionResult(error);
  }
}

/**
 * 解封 —— `BANNED` → `ACTIVE`。
 *
 * ⚠️ **必须有这一步**：此前只有封禁没有解封，运营封错一个人
 * 就永远回不来（只能改库）。
 */
export async function unbanUser(id: string): Promise<ActionResult> {
  try {
    await requireToken();
    await apiFetch(adminPaths.userUnban(id), { method: "POST" });
    revalidatePath("/users");
    return { ok: true };
  } catch (error) {
    return toActionResult(error);
  }
}

/**
 * 调整信用分 —— **绝对值**（不是增量）+ 原因 + 有效期。
 *
 * ⚠️ 值域 0–100 —— 前端先拦一道，后端 DTO 也校验（两道都要有：
 * 前端那道是**体验**，后端那道才是**边界**）。
 */
export async function adjustCreditScore(
  id: string,
  score: number,
  reason: string,
  expiresInDays?: number,
): Promise<ActionResult> {
  const trimmed = reason.trim();
  if (!trimmed) return { ok: false, message: "请填写调整原因" };
  if (!Number.isInteger(score) || score < 0 || score > 100) {
    return { ok: false, message: "信用分必须是 0–100 的整数" };
  }

  try {
    await requireToken();
    await apiFetch(adminPaths.userCreditScore(id), {
      method: "POST",
      body: JSON.stringify({
        score,
        reason: trimmed,
        ...(expiresInDays ? { expiresInDays } : {}),
      }),
    });
    revalidatePath("/users");
    return { ok: true };
  } catch (error) {
    return toActionResult(error);
  }
}

/**
 * 取用户详情 —— **基础信息 + 信用纠偏记录**（「详情」抽屉用）。
 *
 * ⚠️ **按需取**：列表接口不返回纠偏历史（列表要分页），
 * 打开抽屉时才拉这个用户的详情。
 *
 * ⚠️ **手机号仍是掩码** —— 完整手机号要单独权限 + 审计，本期不给，
 * 前端也不许画成明文。
 */
export async function fetchUserDetail(
  id: string,
): Promise<ActionResult & { detail?: AdminUserDetail }> {
  try {
    await requireToken();
    const detail = await apiFetch<AdminUserDetail>(adminPaths.userDetail(id));
    return { ok: true, detail };
  } catch (error) {
    return toActionResult(error);
  }
}
