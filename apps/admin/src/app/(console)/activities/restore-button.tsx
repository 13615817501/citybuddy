"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { restoreActivity } from "./actions";

/**
 * 恢复上架按钮（0010a）—— 出现在**已强制下架**的活动行里。
 *
 * ⚠️ **不做二次确认**：恢复上架**可以撤销**（再下一次架就是），
 * 也不影响别人 —— 按 B 端弹窗规范（「能不能撤销 + 会不会影响别人」
 * 两个都否就直接执行），这里用轻量反馈而不是确认弹窗。
 */
export function RestoreActivityButton({
  id,
  title,
}: {
  id: string;
  title: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function onClick() {
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await restoreActivity(id);
    setBusy(false);
    if (!result.ok) {
      setError(result.message ?? "恢复失败");
      return;
    }
    router.refresh();
  }

  return (
    // ⚠️ **左对齐**（`items-start`）—— 列内容是左对齐的，按钮也得左对齐。
    // 之前写 `items-end`（为了错误提示不换行）把**按钮也推到了右边**，
    // 与上面的「强制下架」按钮错位（实测截图确认）。
    <span className="flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={onClick}
        disabled={busy}
        title={`恢复「${title}」的报名`}
        className="flex items-center gap-space-xs rounded-full bg-tertiary-fixed px-space-md py-space-sm font-label-md text-label-md text-on-tertiary-fixed transition-all hover:opacity-80 active:scale-95 disabled:opacity-50"
      >
        <span className="material-symbols-outlined text-[16px]">undo</span>
        {busy ? "恢复中…" : "恢复上架"}
      </button>
      {error ? (
        <span role="alert" className="text-xs text-rose-500">
          {error}
        </span>
      ) : null}
    </span>
  );
}
