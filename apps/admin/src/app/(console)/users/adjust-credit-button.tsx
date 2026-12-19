"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FieldError } from "@/components/ui/FieldError";
import {
  controlFocus,
  controlHeight,
  controlHover,
  controlSurface,
  controlText,
} from "@/components/ui/control-styles";
import { adjustCreditScore } from "./actions";

/**
 * 信用分人工纠偏（设计稿 B05 的核心操作）。
 *
 * ⚠️ **绝对值不是增量** —— 输入 85 是「把信用分变成 85」，
 * 不是「加 85」。弹窗文案里明说，否则运营会按加分的直觉填。
 *
 * ## 为什么「原因」是必填
 *
 * 纠偏会进 `credit_adjustments`（留痕到有效期结束），
 * 运营台要能回答「这个分为什么是这样、谁改的、什么时候失效的」。
 * **原因不填 = 这条记录没人能解释** —— 所以必填，留空提交被拦。
 *
 * ## 校验时机（`harness/conventions/b-end-form-validation.md`）
 *
 * - **失焦**：查格式（信用分是不是 0–100 的整数）；
 * - **提交**：全扫一遍（空值 + 格式），有错就拦住请求并聚焦第一个错字段；
 * - **改值**：已经在报错态时，改对了立刻消错。
 *
 * ⚠️ **红字挂在控件正下方**（`FieldError` 绝对定位），不撑开弹窗布局。
 */

/** 报错态的输入框 —— 红边 + 红晕（规范 §4）。 */
const inputErrorClass =
  "border-rose-500 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20";

/** 两个字段的报错文案。 */
interface CreditFieldErrors {
  creditScore?: string;
  reason?: string;
}

/** 信用分校验 —— 纯函数（好单测、好复用）。 */
function validateScore(value: string): string | undefined {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 100) {
    return "信用分必须是 0–100 的整数";
  }
  return undefined;
}

/** 原因校验 —— 必填（空值）。 */
function validateReason(value: string): string | undefined {
  return value.trim() ? undefined : "请填写调整原因";
}

export function AdjustCreditScoreButton({
  id,
  nickname,
  current,
}: {
  id: string;
  nickname: string;
  current: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [score, setScore] = useState(String(current));
  const [reason, setReason] = useState("");
  const [days, setDays] = useState("30");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [errors, setErrors] = useState<CreditFieldErrors>({});
  const scoreRef = useRef<HTMLInputElement | null>(null);
  const reasonRef = useRef<HTMLInputElement | null>(null);

  /** 改值时：已经在报错态的字段，改对了立刻消错。 */
  function revalidate(field: keyof CreditFieldErrors, next: string) {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const message =
        field === "creditScore" ? validateScore(next) : validateReason(next);
      return { ...prev, [field]: message };
    });
  }

  /** 失焦校验：查格式（空值留到提交时全扫）。 */
  function onBlur(field: keyof CreditFieldErrors, value: string) {
    const message =
      field === "creditScore" ? validateScore(value) : validateReason(value);
    setErrors((prev) => ({ ...prev, [field]: message }));
  }

  /** 提交前全扫 —— 有错就拦住，不发请求，并聚焦第一个错字段。 */
  function validateBeforeSubmit(): boolean {
    const next: CreditFieldErrors = {
      creditScore: validateScore(score),
      reason: validateReason(reason),
    };
    setErrors(next);
    if (next.creditScore) {
      scoreRef.current?.focus();
      return false;
    }
    if (next.reason) {
      reasonRef.current?.focus();
      return false;
    }
    return true;
  }

  async function onConfirm() {
    if (!validateBeforeSubmit()) return;

    setBusy(true);
    setError("");
    const result = await adjustCreditScore(
      id,
      Number(score),
      reason.trim(),
      days.trim() ? Number(days.trim()) : undefined,
    );
    if (!result.ok) {
      setError(result.message ?? "操作失败");
      setBusy(false);
      return;
    }
    setOpen(false);
    setBusy(false);
    // 列表重新取数（`revalidatePath("/users")` + refresh）→ 信用分立刻变成新值
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          /* ⚠️ **每次打开都重置** —— 上一次填的值（尤其是信用分）不该
             留在下一次里；当前分也可能已经被别人改过了。 */
          setScore(String(current));
          setReason("");
          setDays("30");
          setErrors({});
          setError("");
          setOpen(true);
        }}
        className="flex h-8 items-center gap-space-xs whitespace-nowrap rounded-full bg-secondary-fixed px-space-md font-label-md text-label-md text-on-secondary-fixed-variant transition-all hover:opacity-80 active:scale-95"
      >
        <span className="material-symbols-outlined text-[16px]">
          workspace_premium
        </span>
        信用纠偏
      </button>

      <ConfirmDialog
        open={open}
        title="信用分人工纠偏"
        description={`「${nickname}」当前信用分 ${current}。填写的是调整后的绝对值（不是增量）；有效期内人工值优先，过期自动回归系统算分。`}
        confirmLabel="确认调整"
        busy={busy}
        error={error}
        onConfirm={onConfirm}
        onCancel={() => {
          setOpen(false);
          setError("");
          setErrors({});
        }}
      >
        {/* ⚠️ **`items-start` + `gap-y-6`** —— 规范 §5：
            红字绝对定位挂在控件正下方，间距由 Grid 的 gap 承载（不撑开弹窗）。 */}
        <div className="grid grid-cols-1 items-start gap-y-6">
          {/* 调整后的信用分（必填） */}
          <div className="relative flex flex-col gap-space-xs">
            <label
              htmlFor="field-credit-score"
              className="flex items-center justify-between gap-space-sm font-label-md text-label-md text-on-surface-variant"
            >
              <span className="flex items-center">
                <span aria-hidden="true" className="mr-1 text-rose-500">
                  *
                </span>
                调整后的信用分
              </span>
              <span className="font-label-sm text-label-sm text-on-surface-variant">
                0–100 的整数
              </span>
            </label>
            <div className="relative">
              <input
                id="field-credit-score"
                ref={scoreRef}
                type="number"
                min={0}
                max={100}
                value={score}
                onChange={(e) => {
                  setScore(e.target.value);
                  revalidate("creditScore", e.target.value);
                }}
                onBlur={() => onBlur("creditScore", score)}
                className={`${controlSurface} ${controlHover} ${controlFocus} ${controlHeight} ${controlText} w-full px-space-md ${
                  errors.creditScore ? inputErrorClass : ""
                }`}
              />
              <FieldError field="creditScore" message={errors.creditScore} />
            </div>
          </div>

          {/* 调整原因（必填 —— 进审计，没原因这条记录没人能解释） */}
          <div className="relative flex flex-col gap-space-xs">
            <label
              htmlFor="field-credit-reason"
              className="flex items-center justify-between gap-space-sm font-label-md text-label-md text-on-surface-variant"
            >
              <span className="flex items-center">
                <span aria-hidden="true" className="mr-1 text-rose-500">
                  *
                </span>
                调整原因
              </span>
              <span className="font-label-sm text-label-sm text-on-surface-variant">
                会进信用分变动历史
              </span>
            </label>
            <div className="relative">
              <input
                id="field-credit-reason"
                ref={reasonRef}
                value={reason}
                maxLength={200}
                placeholder="例如：线下配合度高，本次活动全程到场"
                onChange={(e) => {
                  setReason(e.target.value);
                  revalidate("reason", e.target.value);
                }}
                onBlur={() => onBlur("reason", reason)}
                className={`${controlSurface} ${controlHover} ${controlFocus} ${controlHeight} ${controlText} w-full px-space-md ${
                  errors.reason ? inputErrorClass : ""
                }`}
              />
              <FieldError field="reason" message={errors.reason} />
            </div>
          </div>

          {/* 有效期（天）—— 有默认值 30，不填就是 30 天 */}
          <div className="relative flex flex-col gap-space-xs">
            <label
              htmlFor="field-credit-days"
              className="flex items-center justify-between gap-space-sm font-label-md text-label-md text-on-surface-variant"
            >
              <span>有效期（天）</span>
              <span className="font-label-sm text-label-sm text-on-surface-variant">
                过期后回归自动算分
              </span>
            </label>
            <input
              id="field-credit-days"
              type="number"
              min={1}
              max={365}
              value={days}
              onChange={(e) => setDays(e.target.value)}
              className={`${controlSurface} ${controlHover} ${controlFocus} ${controlHeight} ${controlText} w-full px-space-md`}
            />
          </div>
        </div>
      </ConfirmDialog>
    </>
  );
}
