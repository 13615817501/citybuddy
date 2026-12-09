"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog, DialogField } from "@/components/confirm-dialog";
import { CustomSelect } from "@/components/ui/CustomSelect";
import { addSensitiveWord } from "./actions";

/** 敏感词分类（**小写** —— 与 shared 契约一致，后端负责转库枚举）。 */
const CATEGORIES = [
  { value: "porn", label: "色情" },
  { value: "gamble", label: "赌博" },
  { value: "drug", label: "毒品" },
  { value: "traffic", label: "引流" },
  { value: "other", label: "其他" },
];

/** 新增敏感词。 */
export function AddSensitiveWordButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState("");
  const [category, setCategory] = useState("traffic");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function onConfirm() {
    if (!word.trim()) {
      setError("请填写敏感词");
      return;
    }
    setBusy(true);
    setError("");
    const result = await addSensitiveWord(word, category);
    if (!result.ok) {
      setError(result.message ?? "操作失败");
      setBusy(false);
      return;
    }
    setOpen(false);
    setWord("");
    setBusy(false);
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-space-xs rounded-full bg-primary px-space-lg py-space-sm font-label-md text-label-md text-on-primary shadow-sm transition-all hover:opacity-90 active:scale-95"
      >
        <span className="material-symbols-outlined text-[18px]">add</span>
        新增敏感词
      </button>

      <ConfirmDialog
        open={open}
        title="新增敏感词"
        description="新增后这个词会立刻参与发局文案检测 —— 单独出现即拦。若该词已存在（含已停用），会被恢复为启用状态。"
        confirmLabel="确认新增"
        busy={busy}
        error={error}
        onConfirm={onConfirm}
        onCancel={() => {
          setOpen(false);
          setError("");
        }}
      >
        <DialogField
          label="敏感词"
          value={word}
          onChange={(e) => setWord(e.target.value)}
        />
        <label className="flex flex-col gap-space-xs">
          <span className="font-label-md text-label-md text-on-surface-variant">
            分类
          </span>
          {/* 原生 select 退役（与费用模式同一轮）：系统深蓝高亮与 B 端两套语言 */}
          <CustomSelect
            ariaLabel="分类"
            value={category}
            onChange={setCategory}
            options={CATEGORIES}
          />
        </label>
      </ConfirmDialog>
    </>
  );
}
