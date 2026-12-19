"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { CustomDatePicker } from "@/components/ui/CustomDatePicker";
import { CustomTimePicker } from "@/components/ui/CustomTimePicker";
import { FieldError } from "@/components/ui/FieldError";
import { controlSurface } from "@/components/ui/control-styles";
import {
  banExpiryQuick,
  banExpiryToIso,
  validateBanExpiry,
} from "@/lib/ban-expiry";
import { banUser } from "./actions";

/**
 * 封禁用户 —— **永久 / 临时两种形态**。
 *
 * ## 到期时间为什么是「日期 + 时间选择器」
 *
 * ⚠️ 此前是一个**纯文本框**，让运营手输 `2026-12-01T00:00:00.000Z`：
 * - 手输 ISO 字符串必然出错（漏毫秒、写成本地时区）；
 * - `Z`（UTC）与运营脑子里的本地时间差 8 小时，**封禁时间会偏**；
 * - 只选日期更糟 —— 「当天 00:00 还是 23:59 解封」是歧义。
 *
 * 现在改成**日期选择器 + 时间选择器（精确到分钟）**（复用
 * `CustomDatePicker` / `CustomTimePicker`，不是原生面板），
 * 展示与回显都按**本地时区**，提交时转 ISO/UTC。
 *
 * ## 永久 vs 临时
 *
 * - 默认「**永久封禁**」勾选 → **不传**到期时间；
 * - 取消勾选 → 露出日期 + 时间控件，**必填**，留空提交会被拦；
 * - 快捷项（1 天 / 7 天 / 30 天）给临时封禁用，省得手搓。
 *
 * ## 校验时机（规范 §2）
 *
 * - **失焦**：查格式与「是不是过去时间」；
 * - **提交**：全扫一遍，有错就拦住、不发请求；
 * - **改值**：已经在报错态时，改对了立刻消错。
 *
 * ⚠️ **两类错误分开放**：本地校验错误挂在控件正下方（`FieldError`），
 * 服务端失败挂在弹窗底部（`ConfirmDialog` 的 `error`）—— 两回事，不混。
 */
export function BanUserButton({
  id,
  nickname,
}: {
  id: string;
  nickname: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [permanent, setPermanent] = useState(true);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);

  /** 失焦校验：查格式与过去时间（空值留到提交时全扫）。 */
  function validateOnBlur() {
    if (permanent) {
      setFieldError("");
      return;
    }
    setFieldError(validateBanExpiry({ permanent, date, time }) ?? "");
  }

  /** 提交前全扫 —— 有错就拦住，不发请求。 */
  function validateBeforeSubmit(): boolean {
    const message = validateBanExpiry({ permanent, date, time });
    setFieldError(message ?? "");
    return !message;
  }

  async function onConfirm() {
    if (!validateBeforeSubmit()) return;
    setBusy(true);
    setActionError("");
    const until = banExpiryToIso({ permanent, date, time }) ?? undefined;
    const result = await banUser(id, until);
    if (!result.ok) {
      setActionError(result.message ?? "操作失败");
      setBusy(false);
      return;
    }
    setOpen(false);
    setBusy(false);
    setPermanent(true);
    setDate("");
    setTime("");
    setFieldError("");
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-8 items-center gap-space-xs whitespace-nowrap rounded-full bg-error-container px-space-md font-label-md text-label-md text-on-error-container transition-all hover:opacity-80 active:scale-95"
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
        error={actionError}
        onConfirm={onConfirm}
        onCancel={() => {
          setOpen(false);
          setActionError("");
          setFieldError("");
        }}
      >
        {/* 永久 / 临时：勾选框表达语义，不再让用户手填 ISO 字符串 */}
        <label className="flex items-center gap-space-sm">
          <input
            type="checkbox"
            checked={permanent}
            onChange={(e) => {
              setPermanent(e.target.checked);
              if (e.target.checked) setFieldError("");
            }}
            className="h-4 w-4 rounded border-slate-300 accent-primary"
          />
          <span className="font-label-md text-label-md text-on-surface">
            永久封禁
          </span>
        </label>

        {permanent ? (
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            永久封禁需要运营手动解封；需要自动到期就用下面的临时封禁。
          </p>
        ) : (
          <div className="flex flex-col gap-space-xl">
            <span className="font-label-md text-label-md text-on-surface-variant">
              <span className="mr-1 text-rose-500">*</span>
              封禁到期时间
            </span>
            <div className="relative">
              <div className="grid grid-cols-1 items-start gap-x-4 sm:grid-cols-2">
                <CustomDatePicker
                  id="field-ban-until-date"
                  ariaLabel="封禁到期日期"
                  value={date}
                  onChange={(next) => {
                    setDate(next);
                    if (fieldError) setFieldError("");
                  }}
                  onBlur={validateOnBlur}
                  error={Boolean(fieldError)}
                />
                <CustomTimePicker
                  id="field-ban-until-time"
                  ariaLabel="封禁到期时间"
                  value={time}
                  onChange={(next) => {
                    setTime(next);
                    if (fieldError) setFieldError("");
                  }}
                  onBlur={validateOnBlur}
                  error={Boolean(fieldError)}
                />
              </div>
              {/* ⚠️ 错误红字**绝对定位**挂在控件正下方，不撑开弹窗布局 */}
              <FieldError field="banUntil" message={fieldError} />
            </div>
            {/* 快捷项：临时封禁最常见的三档 */}
            <div className="flex flex-wrap items-center gap-space-xs">
              {[1, 7, 30].map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => {
                    const quick = banExpiryQuick(days);
                    setDate(quick.date);
                    setTime(quick.time);
                    if (fieldError) setFieldError("");
                  }}
                  className={`${controlSurface} h-7 rounded-full px-space-sm font-label-sm text-label-sm text-on-surface-variant transition-colors hover:bg-surface-container`}
                >
                  {days} 天
                </button>
              ))}
            </div>
          </div>
        )}
      </ConfirmDialog>
    </>
  );
}
