"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog, DialogField } from "@/components/confirm-dialog";
import { adjustCreditScore } from "./actions";

/**
 * 信用分人工纠偏（设计稿 B05 的核心操作）。
 *
 * ⚠️ **绝对值不是增量** —— 输入 85 是「把信用分变成 85」，
 * 不是「加 85」。弹窗文案里明说，否则运营会按加分的直觉填。
 */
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

  async function onConfirm() {
    const parsed = Number(score);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 100) {
      setError("信用分必须是 0–100 的整数");
      return;
    }
    if (!reason.trim()) {
      setError("请填写调整原因");
      return;
    }

    setBusy(true);
    setError("");
    const result = await adjustCreditScore(
      id,
      parsed,
      reason,
      days.trim() ? Number(days.trim()) : undefined,
    );
    if (!result.ok) {
      setError(result.message ?? "操作失败");
      setBusy(false);
      return;
    }
    setOpen(false);
    setBusy(false);
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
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
        }}
      >
        <DialogField
          label="调整后的信用分"
          hint="0–100 的整数"
          type="number"
          min={0}
          max={100}
          value={score}
          onChange={(e) => setScore(e.target.value)}
        />
        <DialogField
          label="调整原因"
          hint="会进信用分变动历史，必填"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <DialogField
          label="有效期（天）"
          hint="留空按 30 天算；过期后回归自动算分"
          type="number"
          min={1}
          max={365}
          value={days}
          onChange={(e) => setDays(e.target.value)}
        />
      </ConfirmDialog>
    </>
  );
}
