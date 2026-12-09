"use server";

import { revalidatePath } from "next/cache";
import type {
  AdminCreateActivity,
  CopywritingRequest,
  CopywritingResponse,
  CoverUploadUrlRequest,
  CoverUploadUrlResponse,
} from "@citybuddy/shared";
import { apiFetch } from "@/lib/api";
import { adminPaths } from "@/lib/paths";
import { requireToken } from "@/lib/session";
import { toActionResult, type ActionResult } from "@/lib/action-result";

/**
 * 官方种子活动发布（设计稿 B04）的 Server Actions。
 *
 * ⚠️ **契约类型直接来自 `@citybuddy/shared`** —— B 端不依赖 `packages/api-client`
 * （那是生成物），要用的契约一律走 shared（见 `lib/paths.ts` 顶部那段论证）。
 */

/** 带数据的操作结果 —— 帮写与上传地址要把内容回给客户端。 */
export type DataResult<T> =
  { ok: true; data: T } | { ok: false; message: string };

/**
 * 发布官方活动。
 *
 * ⚠️ **`status` 决定是存草稿还是直接上线**：
 * - `"draft"` —— 可逆、不影响他人 → 前端**不弹确认**，直接提交；
 * - `"open"` —— 发布后立刻对 C 端用户可见（影响他人）→ 前端**必须先确认**。
 *
 * ⚠️ 请求体里**没有 `isOfficial`** —— 契约里就没这个字段，标记由服务端强制写入。
 */
export async function submitOfficialActivity(
  input: AdminCreateActivity,
): Promise<ActionResult> {
  try {
    await requireToken();
    await apiFetch(adminPaths.officialActivities, {
      method: "POST",
      body: JSON.stringify(input),
    });
    revalidatePath("/official-activities");
    // 官方局数量变了 → 活动审核页与看板的数字也要跟着刷新
    revalidatePath("/activities");
    revalidatePath("/");
    return { ok: true };
  } catch (error) {
    return toActionResult(error);
  }
}

/**
 * 草稿上线。
 *
 * ⚠️ 会立刻对 C 端可见 → 前端必须走确认弹窗（`publish-draft-button.tsx`）。
 * ⚠️ 后端会**重新校验开始时间** —— 草稿可能存了好几天，存的时候合法、上线时已过期。
 */
export async function publishDraftActivity(id: string): Promise<ActionResult> {
  try {
    await requireToken();
    await apiFetch(adminPaths.officialActivityPublish(id), { method: "POST" });
    revalidatePath("/official-activities");
    revalidatePath("/activities");
    revalidatePath("/");
    return { ok: true };
  } catch (error) {
    return toActionResult(error);
  }
}

/**
 * 取封面图直传地址 —— **只取地址，不上传**。
 *
 * ⚠️ **文件不经过 Next.js 服务端**：拿到预签名地址后由**浏览器直接 PUT 到对象存储**
 * （与 C 端发局页同一条链路，见 `apps/app/src/utils/upload.ts`）。
 * 走服务端中转会白白复制一份 5MB 的内存拷贝，也违背「直传」的规格要求。
 *
 * ⚠️ 归属登记的是**当前运营账号**，不是官方身份 —— 发布时后端按运营账号校验归属，
 * 所以「A 运营签发的 key 由 B 运营发布」会被拒（技术债 ⑰ 的护栏在 B 端一样生效）。
 */
export async function requestCoverUploadUrl(
  input: CoverUploadUrlRequest,
): Promise<DataResult<CoverUploadUrlResponse>> {
  try {
    await requireToken();
    const ticket = await apiFetch<CoverUploadUrlResponse>(
      adminPaths.officialActivityCoverUploadUrl,
      { method: "POST", body: JSON.stringify(input) },
    );
    return { ok: true, data: ticket };
  } catch (error) {
    const result = toActionResult(error);
    return { ok: false, message: result.message ?? "取上传地址失败" };
  }
}

/**
 * AI 帮写文案。
 *
 * ⚠️ **`degraded === true` 时返回的是运营自己填的内容，不是生成的文案** ——
 * 前端必须提示「生成失败」，不能把回显当成生成结果展示（规格：AI 不可用时保留用户输入）。
 */
export async function generateOfficialCopy(
  input: CopywritingRequest,
): Promise<DataResult<CopywritingResponse>> {
  try {
    await requireToken();
    const copy = await apiFetch<CopywritingResponse>(
      adminPaths.officialActivityCopywriting,
      { method: "POST", body: JSON.stringify(input) },
    );
    return { ok: true, data: copy };
  } catch (error) {
    const result = toActionResult(error);
    return { ok: false, message: result.message ?? "AI 帮写失败" };
  }
}
