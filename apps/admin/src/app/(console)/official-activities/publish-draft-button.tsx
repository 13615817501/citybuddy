"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { publishDraftActivity } from "./actions";

/**
 * 草稿「发布上线」按钮（Client Component）。
 *
 * ⚠️ **要走确认弹窗** —— 上线后立刻对 C 端用户可见（影响他人）。
 * 对比「暂存为草稿」：可逆且不影响他人 → 那个不弹确认。
 *
 * ⚠️ 后端会**重新校验开始时间**：草稿可能存了好几天，
 * 存的时候合法、上线时已经过期 → 会收到 `ACTIVITY_ALREADY_STARTED`，
 * 错误就地显示在弹窗里，运营看到后可以去改时间或放弃。
 */
export function PublishDraftButton({
  id,
  title,
}: {
  id: string;
  title: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function onConfirm() {
    setBusy(true);
    setError("");
    const result = await publishDraftActivity(id);
    setBusy(false);
    if (!result.ok) {
      setError(result.message ?? "发布失败");
      return;
    }
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex shrink-0 items-center gap-1 rounded-DEFAULT bg-primary-container px-space-xs py-1 font-label-sm text-label-sm text-on-primary-container transition-all hover:brightness-110"
      >
        {/* 图标是字体连字，不 aria-hidden 会把连字原文读进按钮的 accessible name
            （e2e 按 name 精确匹配会失配） */}
        <span
          aria-hidden="true"
          className="material-symbols-outlined text-[14px]"
        >
          vertical_align_top
        </span>
        <span>发布上线</span>
      </button>

      <ConfirmDialog
        open={open}
        title="确认把这条草稿发布上线？"
        description={`「${title}」上线后会立刻出现在 C 端广场与检索结果里，并带官方活动标记。`}
        confirmLabel="确认上线"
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
