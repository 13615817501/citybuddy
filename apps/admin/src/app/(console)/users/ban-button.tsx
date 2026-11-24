"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog, DialogField } from "@/components/confirm-dialog";
import { banUser } from "./actions";

/** 封禁用户（可选到期时间；不填 = 永久）。 */
export function BanUserButton({
  id,
  nickname,
}: {
  id: string;
  nickname: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [until, setUntil] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function onConfirm() {
    setBusy(true);
    setError("");
    const result = await banUser(id, until.trim() || undefined);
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
        封禁
      </button>

      <ConfirmDialog
        open={open}
        title="封禁用户"
        description={`封禁「${nickname}」后，该用户无法登录、报名或发局。`}
        confirmLabel="确认封禁"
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
          label="封禁到期时间（可选）"
          hint="留空 = 永久封禁。格式如 2026-12-01T00:00:00.000Z"
          placeholder="2026-12-01T00:00:00.000Z"
          value={until}
          onChange={(e) => setUntil(e.target.value)}
        />
      </ConfirmDialog>
    </>
  );
}
