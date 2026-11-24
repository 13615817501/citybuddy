"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { setSensitiveWordEnabled } from "./actions";

/**
 * 停用 / 启用敏感词。
 *
 * ⚠️ 停用的是**软禁用**（记录还在）—— 误停用可以再启用回来。
 */
export function ToggleSensitiveWordButton({
  id,
  word,
  enabled,
}: {
  id: string;
  word: string;
  enabled: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function onConfirm() {
    setBusy(true);
    setError("");
    const result = await setSensitiveWordEnabled(id, !enabled);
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
        className={
          enabled
            ? "flex items-center gap-space-xs rounded-full bg-error-container px-space-md py-space-sm font-label-md text-label-md text-on-error-container transition-all hover:opacity-80 active:scale-95"
            : "flex items-center gap-space-xs rounded-full bg-tertiary-fixed px-space-md py-space-sm font-label-md text-label-md text-on-tertiary-fixed transition-all hover:opacity-80 active:scale-95"
        }
      >
        <span className="material-symbols-outlined text-[16px]">
          {enabled ? "pause_circle" : "play_circle"}
        </span>
        {enabled ? "停用" : "启用"}
      </button>

      <ConfirmDialog
        open={open}
        title={enabled ? "停用敏感词" : "启用敏感词"}
        description={
          enabled
            ? `停用「${word}」后，此后的发局文案检测不再因该词被拦截。记录会保留，可随时启用回来。`
            : `启用「${word}」后，该词会立刻重新参与发局文案检测 —— 单独出现即拦。`
        }
        confirmLabel={enabled ? "确认停用" : "确认启用"}
        danger={enabled}
        busy={busy}
        error={error}
        onConfirm={onConfirm}
        onCancel={() => {
          setOpen(false);
          setError("");
        }}
      />
    </>
  );
}
