"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog, DialogField } from "@/components/confirm-dialog";
import { resolveReport } from "./actions";

/** 处理举报 —— 处理结果必填（规格）。 */
export function ResolveReportButton({ id }: { id: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [resolution, setResolution] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function onConfirm() {
    if (!resolution.trim()) {
      setError("请填写处理结果");
      return;
    }
    setBusy(true);
    setError("");
    const result = await resolveReport(id, resolution);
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
        className="flex items-center gap-space-xs rounded-full bg-primary-fixed px-space-md py-space-sm font-label-md text-label-md text-on-primary-fixed-variant transition-all hover:opacity-80 active:scale-95"
      >
        <span className="material-symbols-outlined text-[16px]">
          fact_check
        </span>
        处理
      </button>

      <ConfirmDialog
        open={open}
        title="处理举报"
        description="处理后举报状态变为「已处理」，处理结果会被记录并可追查。"
        confirmLabel="确认处理"
        busy={busy}
        error={error}
        onConfirm={onConfirm}
        onCancel={() => {
          setOpen(false);
          setError("");
        }}
      >
        <DialogField
          label="处理结果"
          hint="例如：已下架该活动并提醒团长"
          value={resolution}
          onChange={(e) => setResolution(e.target.value)}
        />
      </ConfirmDialog>
    </>
  );
}
