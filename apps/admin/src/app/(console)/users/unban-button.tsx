"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Toast } from "@/components/ui/toast";
import { unbanUser } from "./actions";

/**
 * 解封用户 —— 已封禁行里的**绿色按钮**。
 *
 * ⚠️ **此前已封禁行只有一句歪着的纯文本「已封禁」** ——
 * 看着像数据坏了，而且运营**没有任何办法把封禁撤掉**
 * （后端当时也只有封禁、没有解封）。现在两端都补上了：
 * 后端 `POST /admin/users/:id/unban`，前端这个按钮。
 *
 * ## 配色
 *
 * ⚠️ **浅绿底 + 深绿字**（`tertiary-container` 10% 底 / 同色深字）——
 * 站点 token 里的 `tertiary-fixed`(#6ffbbe) 是**荧光薄荷绿**，
 * 当按钮底色太刺眼；这里用深绿的淡底，柔和且对比够。
 */
export function UnbanUserButton({
  id,
  nickname,
}: {
  id: string;
  nickname: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  async function onConfirm() {
    setBusy(true);
    setError("");
    const result = await unbanUser(id);
    if (!result.ok) {
      setError(result.message ?? "解封失败");
      setBusy(false);
      return;
    }
    setOpen(false);
    setBusy(false);
    setToast("解封成功");
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-8 items-center gap-space-xs whitespace-nowrap rounded-full bg-tertiary-container/10 px-space-md font-label-md text-label-md text-tertiary-container transition-all hover:bg-tertiary-container/20 active:scale-95"
      >
        <span className="material-symbols-outlined text-[16px]">lock_open</span>
        解封
      </button>

      <ConfirmDialog
        open={open}
        title="解封用户"
        description={`确定要解封「${nickname}」吗？解封后该用户将恢复登录权限。`}
        confirmLabel="确认解封"
        busy={busy}
        error={error}
        onConfirm={onConfirm}
        onCancel={() => {
          setOpen(false);
          setError("");
        }}
      />

      {toast ? <Toast message={toast} onClose={() => setToast("")} /> : null}
    </>
  );
}
