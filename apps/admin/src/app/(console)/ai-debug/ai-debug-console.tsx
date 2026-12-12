"use client";

import { useRef, useState } from "react";
import type {
  AiDebugEvalSnapshot,
  AiDebugRunResponse,
} from "@citybuddy/shared";
import { runAiDebug } from "./actions";
import { AiDebugHistoryDrawer } from "./history-drawer";
import { ExcludedCandidatesDrawer } from "./excluded-drawer";
import {
  AiDebugEvalCard,
  AiDebugForm,
  AiDebugHistoryCard,
  AiDebugResultView,
  AiServiceOfflineBanner,
  buildDebugExport,
  type MatchLogRow,
} from "./ai-debug-view";
/**
 * 调试台容器 —— 唯一有状态的部分。
 *
 * 状态只有四样：输入框内容、必填校验的红字、试跑中标记、最近一次试跑结果。
 *
 * ⚠️ **失败时清空上一次的结果**（规格：试跑失败不展示半截数据，也不保留上一次
 * 结果冒充本次）。
 *
 * ⚠️ 试跑期间整块表单被 `fieldset disabled` + 遮罩锁住（用户 2026-12-09 裁决），
 * 运营不会因为「以为卡住了」而连点。
 */
export function AiDebugConsole({
  evalSnapshot,
  evalFailed,
  logs,
  logsFailed,
  aiAvailable,
}: {
  evalSnapshot: AiDebugEvalSnapshot | null;
  evalFailed: boolean;
  logs: MatchLogRow[];
  logsFailed: boolean;
  /** AI 微服务是否连通（**真实探测**的结果，不是猜的） */
  aiAvailable: boolean;
}) {
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);
  const [pending, setPending] = useState(false);
  const [response, setResponse] = useState<AiDebugRunResponse | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [excludedOpen, setExcludedOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  function handleQueryChange(value: string) {
    setQuery(value);
    // 修复反馈（表单校验规范 §2）：已报错时重新输入，符合规则就立刻清错
    if (error && value.trim()) setError(undefined);
  }

  async function handleSubmit() {
    if (pending) return;
    // 必填校验在**提交时**做（规范 §2），并把焦点拉回第一个报错的输入框
    if (!query.trim()) {
      setError("此项为必填");
      inputRef.current?.focus();
      return;
    }

    setPending(true);
    setFailure(null);
    setResponse(null);
    try {
      const result = await runAiDebug(query);
      if (result.ok) {
        setResponse(result.data);
      } else {
        setFailure(result.message);
      }
    } catch {
      setFailure("试跑失败，请稍后重试");
    } finally {
      setPending(false);
    }
  }

  function handleExport() {
    if (!response) return;
    const blob = new Blob([buildDebugExport(response)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `ai-debug-${Date.now()}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      {/* ⚠️ AI 服务未连接 → 顶部黄色警告条（真实探测结果，不是猜的） */}
      {!aiAvailable ? <AiServiceOfflineBanner /> : null}

      <AiDebugForm
        query={query}
        error={error}
        pending={pending}
        inputRef={inputRef}
        onQueryChange={handleQueryChange}
        onSubmit={handleSubmit}
        onPreset={(value) => {
          setQuery(value);
          setError(undefined);
        }}
      />

      {failure ? (
        <p
          role="alert"
          className="rounded bg-error-container px-space-lg py-space-md font-label-md text-label-md text-on-error-container"
        >
          本次试跑失败：{failure}
        </p>
      ) : null}

      <AiDebugResultView
        response={response}
        onExport={handleExport}
        onOpenExcluded={() => setExcludedOpen(true)}
      />

      <AiDebugEvalCard snapshot={evalSnapshot} failed={evalFailed} />

      <AiDebugHistoryCard
        logs={logs}
        failed={logsFailed}
        onOpenAll={() => setHistoryOpen(true)}
        onPick={(value) => {
          setQuery(value);
          setError(undefined);
          inputRef.current?.focus();
        }}
      />

      {/* 「全部历史」抽屉（搜索 + 分页） */}
      <AiDebugHistoryDrawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
      />

      {/* 「全部被排除候选」抽屉（表格 + 分页） */}
      <ExcludedCandidatesDrawer
        open={excludedOpen}
        onClose={() => setExcludedOpen(false)}
        excluded={response?.recall.excluded ?? []}
      />
    </>
  );
}
