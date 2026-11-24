import Link from "next/link";
import { redirect } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { adminPaths } from "@/lib/paths";
import { SENSITIVE_WORD_CATEGORY_LABELS, labelOf } from "@/lib/labels";
import { ErrorBanner } from "@/components/error-banner";
import { AddSensitiveWordButton } from "./add-button";
import { ToggleSensitiveWordButton } from "./toggle-button";

/**
 * 敏感词库（无独立设计稿 —— 按你的裁决**套用 B03/B05 的设计语言**）。
 *
 * ⚠️ 横幅上的「N 词」是**真实计数**（接口一次返回全量词库）——
 * 设计稿 B03 里那个「敏感词库配置 (284词)」按钮在这页有了真数据。
 *
 * ⚠️ 分类筛选在**本页内存里做**（词库是全量小表，接口无分类参数）——
 * 计数徽章也因此是真实的。
 */

interface SensitiveWordRow {
  id: string;
  word: string;
  category: string;
  enabled: boolean;
  createdAt: string;
}

const FILTERS = [
  { value: "", label: "全部" },
  { value: "PORN", label: "色情" },
  { value: "GAMBLE", label: "赌博" },
  { value: "DRUG", label: "毒品" },
  { value: "TRAFFIC", label: "引流" },
  { value: "OTHER", label: "其他" },
];

export default async function SensitiveWordsPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const params = await searchParams;
  const category = params.category ?? "";

  let rows: SensitiveWordRow[] = [];
  let failed = false;

  try {
    rows = await apiFetch<SensitiveWordRow[]>(adminPaths.sensitiveWords);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/login");
    failed = true;
  }

  const visible = category
    ? rows.filter((row) => row.category === category)
    : rows;
  const enabledCount = rows.filter((row) => row.enabled).length;

  return (
    <>
      {/* 横幅 */}
      <div className="relative overflow-hidden rounded-lg bg-surface-container-high/60 p-space-lg shadow-sm">
        <div className="flex flex-col justify-between gap-space-md lg:flex-row lg:items-center">
          <div className="flex items-start gap-space-md">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded bg-secondary/10 text-secondary">
              <span className="material-symbols-outlined text-[28px]">
                spellcheck
              </span>
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-space-sm">
                <span className="font-headline-sm text-headline-sm text-on-surface">
                  敏感词库配置
                </span>
                <span className="rounded-full bg-primary-fixed px-space-xs py-0.5 font-label-sm text-label-sm text-on-primary-fixed-variant">
                  {failed ? "计数不可用" : `${enabledCount} 词启用中`}
                </span>
              </div>
              <p className="mt-1 font-body-sm text-body-sm text-on-surface-variant">
                启用中的词参与发局文案检测（单独出现即拦），与代码内置的保底词表合并生效；
                停用立刻生效，记录保留可随时恢复。
              </p>
            </div>
          </div>
          <div className="shrink-0">
            <AddSensitiveWordButton />
          </div>
        </div>
      </div>

      {failed ? (
        <ErrorBanner message="敏感词库加载失败 —— 下面是空列表，不是「没有敏感词」。" />
      ) : null}

      {/* 分类 Tab（带真实计数） */}
      <div className="flex items-center gap-space-xs overflow-x-auto border-b border-surface-container-highest pb-1">
        {FILTERS.map((f) => {
          const active = category === f.value;
          const count = f.value
            ? rows.filter((r) => r.category === f.value).length
            : rows.length;
          return (
            <Link
              key={f.value || "all"}
              href={
                f.value
                  ? `/sensitive-words?category=${f.value}`
                  : "/sensitive-words"
              }
              className={
                active
                  ? "flex shrink-0 items-center gap-space-xs rounded bg-primary-container px-space-md py-space-sm font-label-lg text-label-lg text-on-primary-container shadow-sm transition-all"
                  : "flex shrink-0 items-center gap-space-xs rounded px-space-md py-space-sm font-label-lg text-label-lg text-on-surface-variant transition-all hover:bg-surface-container"
              }
            >
              <span>{f.label}</span>
              {!failed ? (
                <span
                  className={
                    active
                      ? "rounded-full bg-white/20 px-2 py-0.5 font-label-sm text-label-sm"
                      : "rounded-full bg-surface-container px-2 py-0.5 font-label-sm text-label-sm"
                  }
                >
                  {count}
                </span>
              ) : null}
            </Link>
          );
        })}
      </div>

      {/* 表格卡片 */}
      <div className="overflow-x-auto rounded bg-surface-container-lowest shadow-sm">
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-surface-container bg-surface-container-low font-label-sm text-label-sm text-on-surface-variant">
              <th className="min-w-[160px] py-space-sm px-space-sm">敏感词</th>
              <th className="min-w-[100px] py-space-sm px-space-sm">分类</th>
              <th className="min-w-[90px] py-space-sm px-space-sm">状态</th>
              <th className="min-w-[140px] py-space-sm px-space-sm">
                添加时间
              </th>
              <th className="min-w-[100px] py-space-sm px-space-sm text-right">
                管理操作
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-container-low font-body-sm text-body-sm text-on-surface">
            {visible.length === 0 ? (
              <tr>
                <td
                  colSpan={5}
                  className="px-space-sm py-space-xl text-center text-on-surface-variant"
                >
                  {failed ? "加载失败" : "暂无敏感词"}
                </td>
              </tr>
            ) : (
              visible.map((row) => (
                <tr
                  key={row.id}
                  className="group transition-colors hover:bg-surface-container-low/50"
                >
                  <td className="py-space-sm px-space-sm font-label-md text-label-md">
                    {row.word}
                  </td>
                  <td className="py-space-sm px-space-sm">
                    <span className="rounded-full bg-surface-container px-space-xs py-0.5 font-label-sm text-label-sm text-on-surface-variant">
                      {labelOf(SENSITIVE_WORD_CATEGORY_LABELS, row.category)}
                    </span>
                  </td>
                  <td className="py-space-sm px-space-sm">
                    <span
                      className={
                        row.enabled
                          ? "flex w-max items-center gap-1 rounded-full bg-tertiary-fixed px-space-xs py-0.5 font-label-sm text-label-sm text-on-tertiary-fixed"
                          : "rounded-full bg-surface-container-highest px-space-xs py-0.5 font-label-sm text-label-sm text-on-surface-variant"
                      }
                    >
                      {row.enabled ? (
                        <span className="h-1.5 w-1.5 rounded-full bg-tertiary" />
                      ) : null}
                      {row.enabled ? "启用中" : "已停用"}
                    </span>
                  </td>
                  <td className="py-space-sm px-space-sm text-on-surface-variant">
                    {new Date(row.createdAt).toLocaleString("zh-CN")}
                  </td>
                  <td className="py-space-sm px-space-sm text-right">
                    <ToggleSensitiveWordButton
                      id={row.id}
                      word={row.word}
                      enabled={row.enabled}
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
