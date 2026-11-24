"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog, DialogField } from "@/components/confirm-dialog";
import { offlineActivity } from "./actions";

/**
 * 活动下架按钮（Client Component）。
 *
 * ⚠️ **下架原因必填**（规格：未填写原因时拒绝操作）——
 * 前端先拦一道给即时反馈，后端仍是最终裁决。
 */
export function OfflineActivityButton({
  id,
  title,
}: {
  id: string;
  title: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function onConfirm() {
    if (!reason.trim()) {
      setError("请填写下架原因");
      return;
    }
    setBusy(true);
    setError("");
    const result = await offlineActivity(id, reason);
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
        className="flex items-center gap-space-xs rounded-full bg-error-container px-space-md py-space-sm font-label-md text-label-md text-on-error-container transition-all hover:opacity-80 active:scale-95"
      >
        <span className="material-symbols-outlined text-[16px]">block</span>
        强制下架
      </button>

      <ConfirmDialog
        open={open}
        title="强制下架活动"
        description={`「${title}」下架后，C 端列表与详情页都不再展示它。下架原因会被记录并可追查。`}
        confirmLabel="确认下架"
        danger
        busy={busy}
        error={error}
        onConfirm={onConfirm}
        onCancel={() => {
          setOpen(false);
          setError("");
        }}
      >
        <DialogField
          label="下架原因"
          placeholder="例如：文案含引流信息"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </ConfirmDialog>
    </>
  );
}
