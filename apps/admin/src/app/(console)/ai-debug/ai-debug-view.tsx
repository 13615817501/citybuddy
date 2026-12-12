"use client";

import type {
  AiDebugEvalSnapshot,
  AiDebugRunResponse,
} from "@citybuddy/shared";
import { Badge, Card, CardHeader, GroupedBarChart } from "@citybuddy/ui";
import { FieldError } from "@/components/ui/FieldError";
import {
  controlFocus,
  controlHeight,
  controlHover,
  controlSurface,
  controlText,
} from "@/components/ui/control-styles";

/**
 * 调试台的**纯视图**部分（无状态、无副作用）—— 容器在 `ai-debug-console.tsx`。
 *
 * 拆成纯组件是为了让单测能直接 `renderToStaticMarkup` 断言
 * 「字段缺失就不渲染」「通道缺席显示缺席」「试跑中遮罩 + 表单禁用」，
 * 不必引入 jsdom 与 testing-library。
 *
 * ## 视觉规范从哪来
 *
 * **视觉语言照 `docs/eval/index.html`（检索评测基线页）那一版**：
 * 卡片式分区（白底 + 微阴影 + 圆角）、彩色徽章表达状态、柱状图代替数字表格、
 * 表格里用「✓ / ✕ + 红删除线」表达命中与被排除。
 * 可复用的部件（卡片 / 徽章 / 柱状图）抽在 `packages/ui`，两边共用同一套。
 *
 * ⚠️ **这里只渲染后端给的数据** —— 设计稿 B06 画了但契约里没有的维度
 * （置信度、细分类目、坐标 / 半径 / 距离、社交氛围、独立信用通道、敏感词拦截率、
 * 索引类型、P99）**一个都不画**。契约里没有字段，这里就没有渲染分支。
 */

/** 预置场景 —— 只是把 query 文本填进输入框，**不带任何参数**。 */
export const PRESET_QUERIES: ReadonlyArray<{ label: string; query: string }> = [
  {
    label: "周末滨江羽毛球（预算 / 运动）",
    query: "周末滨江羽毛球，50元以内，新手友好",
  },
  {
    label: "今晚下班精酿社交（时段 / 区域）",
    query: "今晚下班后想找人喝精酿聊天，静安寺附近",
  },
  {
    label: "周日低强度户外（类别 / 强度）",
    query: "周日全天徒步骑行，新手，不要太累",
  },
];

// ---------------------------------------------------------------- 导出

/** 本次试跑的诊断数据 → 导出的 JSON 文本（与页面展示的是同一份响应）。 */
export function buildDebugExport(response: AiDebugRunResponse): string {
  return JSON.stringify(response, null, 2);
}

// ---------------------------------------------------------------- 小组件

function yuan(cents: number | null): string {
  return cents === null ? "免费 / 未填" : `${(cents / 100).toFixed(2)} 元`;
}

// ---------------------------------------------------------------- 表单

/**
 * 试跑表单。
 *
 * 表单校验规范（`harness/conventions/b-end-form-validation.md`）：
 * - 必填项 Label 前置红星（§1）；
 * - 必填校验在**提交时**做（§2），不随输入过程报错；
 * - 已报错时重新输入**立刻清错**（§2 修复反馈）；
 * - 红字用统一 `FieldError`，绝对定位不占流（§4 / §5）。
 *
 * 用户 2026-12-09 裁决：试跑期间要有**全局遮罩 + 整个表单区域禁用**，
 * 不能让运营以为卡死了而连点。
 */
export function AiDebugForm({
  query,
  error,
  pending,
  inputRef,
  onQueryChange,
  onSubmit,
  onPreset,
}: {
  query: string;
  error?: string;
  pending: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  onQueryChange: (value: string) => void;
  onSubmit: () => void;
  onPreset: (value: string) => void;
}) {
  return (
    <Card>
      <div className="relative">
        <fieldset
          disabled={pending}
          aria-busy={pending}
          className="grid items-start gap-y-6"
        >
          <div className="relative">
            <label
              htmlFor="ai-debug-query"
              className="flex items-center font-headline-sm text-headline-sm text-on-surface"
            >
              <span className="mr-1 text-rose-500">*</span>
              用户自然语言 Query 测试输入
            </label>
            <div className="relative mt-space-sm">
              <input
                ref={inputRef}
                id="ai-debug-query"
                name="query"
                type="text"
                maxLength={200}
                value={query}
                onChange={(event) => onQueryChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    onSubmit();
                  }
                }}
                placeholder="输入自然语言 Query，例如：周末滨江羽毛球，50元以内，新手友好"
                aria-invalid={error ? true : undefined}
                className={`${controlSurface} ${controlHover} ${controlHeight} ${controlText} w-full px-space-md ${
                  error
                    ? "border-rose-500 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20"
                    : controlFocus
                }`}
              />
              <FieldError message={error} field="query" />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-space-md">
            <div className="flex flex-wrap items-center gap-space-xs">
              <span className="font-label-sm text-label-sm text-on-surface-variant">
                预置场景：
              </span>
              {PRESET_QUERIES.map((preset) => (
                <button
                  key={preset.query}
                  type="button"
                  onClick={() => onPreset(preset.query)}
                  className="rounded-full bg-surface-container px-space-md py-1.5 font-label-md text-label-md text-on-surface transition-colors hover:bg-surface-container-highest disabled:opacity-50"
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onSubmit}
              className="flex items-center gap-space-xs rounded-full bg-primary px-space-lg py-2 font-label-lg text-label-lg text-on-primary shadow-md transition-all hover:shadow-lg active:scale-95 disabled:opacity-50"
            >
              <span
                className="material-symbols-outlined text-[18px]"
                aria-hidden="true"
              >
                play_arrow
              </span>
              执行混合检索调试
            </button>
          </div>
        </fieldset>

        {pending ? (
          <div
            role="status"
            aria-live="polite"
            className="absolute inset-0 z-50 flex items-center justify-center gap-space-sm rounded bg-surface/80 backdrop-blur-sm"
          >
            <span
              className="material-symbols-outlined animate-spin text-[24px] text-primary"
              aria-hidden="true"
            >
              progress_activity
            </span>
            <span className="font-label-lg text-label-lg text-on-surface">
              AI 分析中…
            </span>
          </div>
        ) : null}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- 意图区

/**
 * Stage 1：意图提取。
 *
 * **左右分栏**：左边是提取出的维度标签（Grid），右边是**深色代码块**里的真实意图 JSON。
 * 两栏顶对齐，网格用 `items-start`。
 */
function IntentSection({ response }: { response: AiDebugRunResponse }) {
  const { intent } = response;
  // 只列**识别到的**维度 —— 没识别到的不画（不显示「无限制」这类编造值）
  //
  // ⚠️ **城市编码不占一张卡** —— 它是每次都一样的常量（试跑不带用户上下文，
  // 一律是产品默认城市），不是「从 query 里提取出来的维度」。
  // 把它和「分类 / 区域 / 预算」并排放着，会让人以为「识别出了 3 个维度」。
  const dimensions: Array<{ label: string; value: string; hint?: string }> = [];
  if (intent.categories.length > 0) {
    dimensions.push({
      label: "分类",
      value: intent.categories.join("、"),
      hint: intent.categoryMode === "any" ? "任一满足即可" : "需全部满足",
    });
  }
  if (intent.district) {
    dimensions.push({
      label: "区域",
      value: intent.district,
      hint: intent.districtCode ?? undefined,
    });
  }
  if (intent.budgetCents !== null) {
    dimensions.push({
      label: "预算上限",
      value: `${(intent.budgetCents / 100).toFixed(2)} 元`,
    });
  }
  if (intent.earliestHour !== null) {
    dimensions.push({ label: "最早开始", value: `${intent.earliestHour} 点` });
  }
  if (intent.latestHour !== null) {
    dimensions.push({ label: "最晚开始", value: `${intent.latestHour} 点` });
  }

  return (
    <Card>
      <CardHeader
        icon="neurology"
        title="意图提取"
        subtitle="Agent 从自然语言里抽出的结构化过滤条件"
        actions={
          <Badge tone={intent.source === "llm" ? "primary" : "danger"} dot>
            {intent.source === "llm" ? "模型提取" : "规则降级"}
          </Badge>
        }
      />

      <div className="mt-space-lg grid grid-cols-1 items-start gap-space-lg lg:grid-cols-12">
        {/* 左：维度标签 Grid（2/3） */}
        <div className="grid grid-cols-2 gap-space-sm md:grid-cols-3 lg:col-span-7">
          {dimensions.map((dim) => (
            <div
              key={dim.label}
              className="flex min-w-0 flex-col justify-between rounded bg-surface-container-low p-space-md"
            >
              <span className="truncate font-label-sm text-label-sm text-on-surface-variant">
                {dim.label}
              </span>
              <div className="mt-space-sm min-w-0">
                <div className="truncate font-headline-sm text-headline-sm text-primary">
                  {dim.value}
                </div>
                {dim.hint ? (
                  <span className="block truncate font-body-sm text-body-sm text-on-surface-variant">
                    {dim.hint}
                  </span>
                ) : null}
              </div>
            </div>
          ))}
        </div>

        {/* 右：深色代码块（1/3）—— 真实意图 JSON */}
        <div className="lg:col-span-5">
          <div className="flex flex-col overflow-hidden rounded bg-[#1e1e2e]">
            <div className="flex items-center justify-between px-space-md pt-space-md">
              <span className="font-mono text-[11px] text-[#a6adc8]">
                AGENT_EXTRACTED_JSON
              </span>
              <span className="font-label-sm text-label-sm text-[#6c7086]">
                耗时 {response.latencyMs} ms
              </span>
            </div>
            {/* ⚠️ **不设固定高度**（布局规范 §2.1：控制台内页禁止 `h-[…]`）——
                内容多就让它自然长高，页面级滚动条消化。 */}
            <pre className="overflow-x-auto p-space-md font-mono text-[11px] leading-relaxed text-[#e6e6ef]">
              {JSON.stringify(intent, null, 2)}
            </pre>
          </div>
        </div>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- 召回区

/** 一路召回通道的卡片 —— 展示 **Top 5** 命中。 */
function ChannelColumn({
  label,
  channel,
}: {
  label: string;
  channel: AiDebugRunResponse["recall"]["channels"][number];
}) {
  const top = channel.hits.slice(0, TOP_HITS);
  return (
    <div className="flex flex-col rounded bg-surface-container-low p-space-md">
      <div className="flex items-center justify-between gap-space-xs pb-space-sm">
        <span className="font-headline-sm text-headline-sm text-on-surface">
          {label}
        </span>
        <Badge tone={channel.available ? "primary" : "neutral"} dot>
          {channel.available ? `${channel.hits.length} 条命中` : "缺席"}
        </Badge>
      </div>
      {!channel.available ? (
        <p className="font-body-sm text-body-sm text-on-surface-variant">
          缺席：{channel.unavailableReason ?? "原因未提供"}
        </p>
      ) : channel.hits.length === 0 ? (
        <p className="font-body-sm text-body-sm text-on-surface-variant">
          本次没有命中任何活动
        </p>
      ) : (
        <ul className="flex flex-col gap-space-xs">
          {top.map((hit) => (
            <li
              key={`${channel.channel}-${hit.activityId}`}
              className="flex items-center justify-between gap-space-xs rounded bg-surface-container-lowest p-space-sm"
            >
              <div className="flex min-w-0 items-center gap-space-sm">
                {/*
                  ⚠️ **排名号要留够宽度** —— 原来 `w-5` 只有 20px，
                  `#10` / `#11` 会被挤到标题上（看起来像「#1官方冷启验证…」）。
                */}
                <span className="w-7 shrink-0 text-right font-headline-sm text-headline-sm text-primary tabular-nums">
                  #{hit.rank}
                </span>
                <span className="truncate font-label-lg text-label-lg text-on-surface">
                  {hit.title}
                </span>
              </div>
              <span className="shrink-0 font-label-md text-label-md text-on-surface-variant tabular-nums">
                {hit.score.toFixed(3)}
              </span>
            </li>
          ))}
          {channel.hits.length > TOP_HITS ? (
            <li className="px-space-sm font-label-sm text-label-sm text-on-surface-variant">
              还有 {channel.hits.length - TOP_HITS} 条未显示
            </li>
          ) : null}
        </ul>
      )}
    </div>
  );
}

/**
 * 「被排除的候选」在**主页面**展示的条数。
 *
 * ⚠️ **主页面只展示 5 条**（用户 2026-12-10 指令）：
 * 主页面**绝对不允许**用 `max-h` / `overflow-y-auto` 做内部滚动
 * （布局规范 §2.1 严禁嵌套滚动），而全量有 100+ 条 —— 列全会把页面撑到
 * 一万多像素，把下面的融合排名与评测快照挤出屏幕。
 *
 * ⚠️ **全量在抽屉里看**（浮层内部可以滚动，不破坏主文档流）。
 */
const EXCLUDED_PREVIEW_COUNT = 5;

/** 每路召回通道展示的命中条数（Top 5）。 */
const TOP_HITS = 5;

/**
 * Stage 2：各路召回与候选集约束。
 *
 * **被排除的活动**用紧凑单行 + 浅色原因徽章（用户 2026-12-10 指令）：
 * 「被过滤」不是「删除」—— 红色叉 + 删除线制造了强烈的报错感。
 */
function RecallSection({
  response,
  onOpenExcluded,
}: {
  response: AiDebugRunResponse;
  /** 打开「全部被排除候选」抽屉 */
  onOpenExcluded?: () => void;
}) {
  const { recall } = response;
  const shownExcluded = recall.excluded.slice(0, EXCLUDED_PREVIEW_COUNT);

  return (
    <Card>
      <CardHeader
        icon="call_split"
        title="三路召回明细"
        subtitle="结构过滤只决定候选范围，不参与相关性打分 —— 下面两路才打分"
        actions={
          <Badge tone="secondary" dot>
            结构过滤后候选 {recall.candidateCount} 条
          </Badge>
        }
      />

      <div className="mt-space-lg grid grid-cols-1 gap-space-lg lg:grid-cols-2">
        {recall.channels.map((channel) => (
          <ChannelColumn
            key={channel.channel}
            label={
              channel.channel === "sparse"
                ? "通道 A：稀疏检索（BM25）"
                : "通道 B：稠密检索（向量语义）"
            }
            channel={channel}
          />
        ))}
      </div>

      {recall.fallback.length > 0 ? (
        <div className="mt-space-lg rounded bg-surface-container-low p-space-md">
          <div className="flex items-center gap-space-xs">
            <Badge tone="primary" dot>
              兜底层
            </Badge>
            <span className="font-label-sm text-label-sm text-on-surface-variant">
              通过结构过滤但没被任何通道命中（按热度与信用分排序保留）
            </span>
          </div>
          <ul className="mt-space-sm flex flex-col gap-1">
            {recall.fallback.map((item) => (
              <li
                key={item.activityId}
                className="font-body-sm text-body-sm text-on-surface"
              >
                {item.title}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {recall.excluded.length > 0 ? (
        <div className="mt-space-lg overflow-hidden rounded bg-surface-container-low">
          <div className="flex items-center justify-between gap-space-xs px-space-md py-space-sm">
            <span className="font-label-sm text-label-sm text-on-surface-variant">
              被排除的候选
            </span>
            <Badge tone="neutral" dot>
              {recall.excluded.length} 条
            </Badge>
          </div>
          {/*
            ⚠️ **紧凑单行 + 浅色徽章**（用户 2026-12-10 指令）：
            - **没有 ❌ 图标、没有红色删除线** —— 「被过滤」不是「删除」，
              原来的红叉 + 删除线制造了强烈的报错感；
            - 标题用**正常的中灰色**（`text-slate-700`）；
            - 原因做成**极简浅色胶囊**，多个原因并排；
            - **一行一条**（原来是两行），主页面高度才稳。
          */}
          <ul className="divide-y divide-surface-container-lowest">
            {shownExcluded.map((item) => (
              <li
                key={item.activityId}
                className="flex flex-wrap items-center justify-between gap-space-sm px-space-md py-space-sm"
              >
                <span className="min-w-0 truncate font-body-sm text-body-sm text-slate-700">
                  {item.title}
                </span>
                <span className="flex shrink-0 flex-wrap items-center gap-1">
                  {item.reasons.map((reason) => (
                    <span
                      key={reason}
                      className="rounded-full bg-rose-50 px-2 py-0.5 text-xs text-rose-600"
                    >
                      {reason}
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
          {recall.excluded.length > shownExcluded.length ? (
            <div className="border-t border-surface-container-lowest px-space-md py-space-sm">
              <button
                type="button"
                onClick={onOpenExcluded}
                className="font-label-md text-label-md text-primary transition-colors hover:underline"
              >
                查看全部 {recall.excluded.length} 条被排除候选 →
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}

// ---------------------------------------------------------------- 融合区

const REASON_SOURCE_TONES: Record<string, "primary" | "secondary" | "neutral"> =
  {
    llm: "primary",
    rules: "neutral",
    unknown: "secondary",
  };

const REASON_SOURCE_LABELS: Record<string, string> = {
  llm: "模型生成",
  rules: "规则文案",
  unknown: "来自 AI 服务，但本批已降级、逐条来源不可分",
};

/**
 * Stage 3：RRF 融合排名。
 *
 * **列表形态**（用户 2026-12-10 指令）：
 * 左侧大号排名数字 → 中间活动标题 → 右侧紫色 RRF 分数 → 最右浅紫「AI 匹配理由」气泡。
 */
function FusedSection({
  response,
  onExport,
}: {
  response: AiDebugRunResponse;
  onExport?: () => void;
}) {
  const { fused } = response;
  const k = response.config.rrfK;

  return (
    <Card>
      <CardHeader
        icon="merge"
        title="RRF 融合排名"
        subtitle="融合得分 = Σ 1 / (k + 各路排名) · 分数越高越靠前"
        actions={
          <>
            <Badge tone="primary" dot>
              融合常数 k = {k}
            </Badge>
            {response.coldStart ? (
              <Badge tone="secondary" dot>
                已触发冷启动排序
              </Badge>
            ) : null}
          </>
        }
      />

      {fused.length === 0 ? (
        <p className="mt-space-lg font-body-md text-body-md text-on-surface-variant">
          没有满足条件的活动
        </p>
      ) : (
        <ul className="mt-space-lg flex flex-col gap-space-sm">
          {fused.map((item, index) => (
            <li
              key={item.activityId}
              className="flex flex-wrap items-center gap-space-md rounded bg-surface-container-low p-space-md"
            >
              {/* ① 左侧大号排名 */}
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-container font-display-stat text-display-stat text-on-primary-container">
                {index + 1}
              </span>

              {/* ② 中间：活动标题 + 关键信息 */}
              <div className="min-w-[200px] flex-1">
                <div className="font-headline-sm text-headline-sm text-on-surface">
                  {item.title}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-space-xs font-body-sm text-body-sm text-on-surface-variant">
                  <span>
                    {item.district ?? "未填区域"} · {yuan(item.feeCents)}
                  </span>
                  <span>
                    {item.enrolledCount}/{item.capacity} 人已报
                  </span>
                  {item.isOfficial ? <Badge tone="primary">官方</Badge> : null}
                  {item.fromFallback ? (
                    <Badge tone="neutral">兜底层</Badge>
                  ) : null}
                  {item.tieBreak.applied ? (
                    <Badge tone="secondary">同分</Badge>
                  ) : null}
                </div>
                {/* 各路排名（徽章） */}
                <div className="mt-1 flex flex-wrap items-center gap-space-xs">
                  <Badge tone="primary">
                    稀疏{" "}
                    {item.channelRanks.sparse === null
                      ? "未命中"
                      : `#${item.channelRanks.sparse}`}
                  </Badge>
                  <Badge tone="secondary">
                    稠密{" "}
                    {item.channelRanks.dense === null
                      ? "未命中"
                      : `#${item.channelRanks.dense}`}
                  </Badge>
                  <span className="font-label-sm text-label-sm text-on-surface-variant tabular-nums">
                    匹配度 {item.matchScore}
                  </span>
                </div>
              </div>

              {/* ③ 右侧：紫色 RRF 分数 */}
              <div className="shrink-0 text-right">
                <div className="font-display-stat text-display-stat text-primary tabular-nums">
                  {item.rrfScore.toFixed(4)}
                </div>
                <div className="font-label-sm text-label-sm text-on-surface-variant tabular-nums">
                  {item.contributions.length === 0
                    ? "无通道贡献"
                    : item.contributions
                        .map((c) => `1/(${k}+${c.rank})`)
                        .join(" + ")}
                </div>
              </div>

              {/* ④ 最右：浅紫「AI 匹配理由」气泡 */}
              <div className="min-w-[220px] max-w-[320px] flex-1 rounded-lg bg-primary-fixed/60 p-space-md">
                <div className="flex items-center gap-space-xs">
                  <span
                    className="material-symbols-outlined text-[14px] text-primary"
                    aria-hidden="true"
                  >
                    auto_awesome
                  </span>
                  <span className="font-label-sm text-label-sm text-on-primary-fixed-variant">
                    AI 匹配理由
                  </span>
                </div>
                <p className="mt-1 font-body-sm text-body-sm leading-snug text-on-surface">
                  {item.reason}
                </p>
                <div className="mt-1">
                  <Badge
                    tone={REASON_SOURCE_TONES[item.reasonSource] ?? "neutral"}
                  >
                    {REASON_SOURCE_LABELS[item.reasonSource] ??
                      item.reasonSource}
                  </Badge>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-space-lg flex flex-wrap items-center justify-between gap-space-md rounded bg-surface-container-low px-space-md py-space-sm">
        <span className="font-body-sm text-body-sm text-on-surface-variant">
          本次实际配置：融合常数 k = {k}；向量模型{" "}
          {response.config.embeddingModel ?? "未取得（稠密通道缺席）"}
        </span>
        {onExport ? (
          <button
            type="button"
            onClick={onExport}
            className="flex items-center gap-1 rounded-full bg-surface-container-lowest px-space-md py-1.5 font-label-md text-label-md text-on-surface transition-colors hover:bg-surface-container"
          >
            <span
              className="material-symbols-outlined text-[16px]"
              aria-hidden="true"
            >
              file_download
            </span>
            导出本条检索诊断 JSON
          </button>
        ) : null}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- 降级条

/**
 * 降级条 —— 如实展示，不把降级结果呈现为正常 AI 结果。
 *
 * ⚠️ **用中性色不用红色**（用户 2026-12-10 指令）：
 * 降级是**预期行为**（AI 不可用或超时 → 按条件筛选），不是故障；
 * 满屏红色会引发焦虑。真正需要报警的是「AI 服务没连上」——
 * 那由顶部的**黄色**警告条负责（`AiServiceOfflineBanner`）。
 */
function DegradeBar({ response }: { response: AiDebugRunResponse }) {
  const DEGRADE_LABELS: Record<string, string> = {
    intent: "意图提取降级为规则版",
    embedding: "查询向量化失败，稠密通道缺席",
    reason: "匹配理由降级（部分或全部回退为规则文案）",
  };
  return (
    <div
      role={response.degraded ? "status" : undefined}
      className={
        response.degraded
          ? "flex flex-wrap items-center gap-space-xs rounded-full bg-surface-container-high px-space-md py-1.5 font-label-md text-label-md text-on-surface-variant"
          : "flex flex-wrap items-center gap-space-xs rounded-full bg-tertiary-fixed px-space-md py-1.5 font-label-md text-label-md text-on-tertiary-fixed"
      }
    >
      <span
        className={
          response.degraded
            ? "h-2 w-2 rounded-full bg-outline"
            : "h-2 w-2 rounded-full bg-tertiary"
        }
        aria-hidden="true"
      />
      {response.degraded
        ? `已降级：${response.degradeReasons
            .map((reason) => DEGRADE_LABELS[reason] ?? reason)
            .join("；")}`
        : "本次试跑未降级"}
    </div>
  );
}

// ---------------------------------------------------------------- 结果总成

/** 试跑结果（纯展示）。`response` 为 null 时整块不渲染。 */
export function AiDebugResultView({
  response,
  onExport,
  onOpenExcluded,
}: {
  response: AiDebugRunResponse | null;
  onExport?: () => void;
  /** 打开「全部被排除候选」抽屉 */
  onOpenExcluded?: () => void;
}) {
  if (!response) return null;

  return (
    <div className="flex flex-col gap-space-lg">
      <DegradeBar response={response} />
      <IntentSection response={response} />
      <RecallSection response={response} onOpenExcluded={onOpenExcluded} />
      <FusedSection response={response} onExport={onExport} />
    </div>
  );
}

// ---------------------------------------------------------------- 评测快照

/** 策略短名（横轴标签）—— 与评测基线页的口径一致。 */
const STRATEGY_SHORT: Record<string, string> = {
  structured: "结构",
  sparse: "稀疏",
  dense: "稠密",
  "hybrid-structured-sparse": "混合+结构",
  "hybrid-all": "混合 all",
};

/**
 * 策略的**主次配色**（用户 2026-12-10 指令）。
 *
 * ⚠️ 「全是一个紫色的柱子，无法区分策略」→ 主线策略（`hybrid-all`，线上口径）
 * 用**深紫** `#4F46E5`，其余用**浅紫 / 浅蓝 / 浅灰** 区分。
 *
 * ⚠️ **SVG 用 `fill-*`、HTML 用 `bg-*`** —— 同一个颜色要写两遍，
 * 因为 Tailwind 的 `fill-` 与 `bg-` 是两个不同的工具类。
 * ⚠️ **深色柱配白字、浅色柱配深字** —— 否则浅色柱上的数值看不清。
 */
const STRATEGY_FILL: Record<string, string> = {
  "hybrid-all": "fill-[#4F46E5]",
  "hybrid-structured-sparse": "fill-[#A5B4FC]",
  structured: "fill-[#93C5FD]",
  sparse: "fill-[#CBD5E1]",
  dense: "fill-[#C7D2FE]",
};

const STRATEGY_BG: Record<string, string> = {
  "hybrid-all": "bg-[#4F46E5]",
  "hybrid-structured-sparse": "bg-[#A5B4FC]",
  structured: "bg-[#93C5FD]",
  sparse: "bg-[#CBD5E1]",
  dense: "bg-[#C7D2FE]",
};

const STRATEGY_LABEL_COLOR: Record<string, string> = {
  "hybrid-all": "fill-white",
  "hybrid-structured-sparse": "fill-[#1e1e2e]",
  structured: "fill-[#1e1e2e]",
  sparse: "fill-[#1e1e2e]",
  dense: "fill-[#1e1e2e]",
};

/**
 * 检索评测快照 —— **柱状图**（不是数字表格）。
 *
 * 视觉照 `docs/eval/index.html`：横轴是策略、柱子是各路得分，
 * 数值标签在柱内（够高时）。
 *
 * ⚠️ **没有快照时整块不渲染**（不显示占位数字）——
 * 部署镜像里可能没有 `evals/` 目录，那是正常情况。
 */
export function AiDebugEvalCard({
  snapshot,
  failed,
}: {
  snapshot: AiDebugEvalSnapshot | null;
  failed: boolean;
}) {
  if (failed) {
    return (
      <Card>
        <CardHeader icon="query_stats" title="检索评测快照" />
        <p className="mt-space-md font-body-sm text-body-sm text-on-surface-variant">
          评测快照读取失败 —— 调试台其余部分不受影响。
        </p>
      </Card>
    );
  }
  if (!snapshot) return null;

  // 三个指标各一张图（横轴 = 策略）—— 与评测基线页「Recall / MRR / NDCG 三张图」同构
  const metrics: Array<{
    key: "avgRecall" | "avgMrr" | "avgNdcg";
    label: string;
  }> = [
    { key: "avgRecall", label: "Recall@10" },
    { key: "avgMrr", label: "MRR" },
    { key: "avgNdcg", label: "NDCG@10" },
  ];

  return (
    <Card>
      <CardHeader
        icon="query_stats"
        title="检索评测快照"
        subtitle="同一评测集上各路召回策略的排序质量"
        actions={
          <>
            <Badge tone="primary" dot>
              评测日期 {snapshot.date}
            </Badge>
            <Badge tone="secondary" dot>
              意图口径 {snapshot.intentMode === "llm" ? "模型版" : "规则版"}
            </Badge>
            <Badge tone="neutral" dot>
              样本量 {snapshot.sampleSize} 条
            </Badge>
          </>
        }
      />

      {/* 图例 —— 多色分类后必须有图例，否则颜色没有语义 */}
      <div className="mt-space-lg flex flex-wrap items-center gap-space-md rounded bg-surface-container-low px-space-md py-space-sm">
        <span className="font-label-sm text-label-sm text-on-surface-variant">
          策略
        </span>
        {snapshot.strategies.map((s) => (
          <span
            key={s.strategy}
            className="flex items-center gap-1.5 font-label-sm text-label-sm text-on-surface-variant"
          >
            <span
              className={`h-2.5 w-2.5 shrink-0 rounded-sm ${
                STRATEGY_BG[s.strategy] ?? "bg-primary"
              }`}
              aria-hidden="true"
            />
            {STRATEGY_SHORT[s.strategy] ?? s.strategy}
          </span>
        ))}
      </div>

      <div className="mt-space-lg grid grid-cols-1 gap-space-lg lg:grid-cols-3">
        {metrics.map((metric) => (
          <div
            key={metric.key}
            className="rounded bg-surface-container-low p-space-md"
          >
            <div className="font-label-lg text-label-lg text-on-surface">
              {metric.label}
            </div>
            <GroupedBarChart
              ariaLabel={`${metric.label}：各路召回策略的得分`}
              groups={snapshot.strategies.map((s) => ({
                key: s.strategy,
                label: s.strategy,
                short: STRATEGY_SHORT[s.strategy] ?? s.strategy,
              }))}
              series={[
                {
                  key: metric.key,
                  name: metric.label,
                  fillClass: "fill-primary",
                  // 主次高亮：线上口径（hybrid-all）深紫，其余浅色区分
                  fillByGroup: Object.fromEntries(
                    snapshot.strategies.map((s) => [
                      s.strategy,
                      STRATEGY_FILL[s.strategy] ?? "fill-primary",
                    ]),
                  ),
                  labelColorByGroup: Object.fromEntries(
                    snapshot.strategies.map((s) => [
                      s.strategy,
                      STRATEGY_LABEL_COLOR[s.strategy] ?? "fill-white",
                    ]),
                  ),
                  values: Object.fromEntries(
                    snapshot.strategies.map((s) => [s.strategy, s[metric.key]]),
                  ),
                  tip: (groupKey, value) =>
                    `${metric.label} · ${STRATEGY_SHORT[groupKey] ?? groupKey}：${value.toFixed(3)}`,
                },
              ]}
              format={(v) => v.toFixed(2)}
            />
          </div>
        ))}
      </div>

      {/* 误召回：数量类指标不适合画在同一根 y 轴上，用一行徽章列出 */}
      <div className="mt-space-lg flex flex-wrap items-center gap-space-sm rounded bg-surface-container-low p-space-md">
        <span className="font-label-sm text-label-sm text-on-surface-variant">
          无解误召回（期望为空却返回了结果的条数）
        </span>
        {snapshot.strategies.map((s) => (
          <Badge
            key={s.strategy}
            tone={s.noMatchFalsePositive === 0 ? "success" : "danger"}
            dot
          >
            {STRATEGY_SHORT[s.strategy] ?? s.strategy} {s.noMatchFalsePositive}
          </Badge>
        ))}
      </div>

      <p className="mt-space-md font-body-sm text-body-sm text-on-surface-variant">
        快照文件：{snapshot.file}（只读展示，不在页面里重跑评测）
      </p>
    </Card>
  );
}

// ---------------------------------------------------------------- 匹配记录

export interface MatchLogRow {
  id: string;
  query: string;
  degraded: boolean;
  latencyMs: number;
  createdAt: string;
}

/**
 * 首页只展示的记录条数（用户 2026-12-10 指令：「主页极简」）。
 *
 * ⚠️ **完整历史在抽屉里**（带搜索与分页）—— 首页只当「最近发生过什么」的入口。
 */
export const HISTORY_PREVIEW_COUNT = 5;

/**
 * 前端清洗：去掉**完全重复**的查询词（同一个 query 只留最新一条）。
 *
 * ⚠️ 为什么要前端做而不是数据库做：匹配日志是**审计记录**，不能因为重复就删 ——
 * 删了就丢了「这个 query 被问了几次」的信息。界面上去重即可，库里照旧。
 */
export function dedupeMatchLogs(logs: MatchLogRow[]): MatchLogRow[] {
  const seen = new Set<string>();
  const result: MatchLogRow[] = [];
  for (const log of logs) {
    const key = log.query.trim();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(log);
  }
  return result;
}

/**
 * 最近的匹配记录 —— **主次分离**（用户 2026-12-10 指令）。
 *
 * - 主体：最新 5 条（去重后），点一条把查询词填回输入框；
 * - 次要：「查看全部历史」按钮 → 抽屉（搜索 + 分页）。
 *
 * ⚠️ **降级态用中性灰「纯结构化」而不是满屏红「已降级」** —— 降级是
 * **预期行为**（AI 不可用时按条件筛选），不是故障；满屏红色会引发焦虑。
 * 真出问题时，顶部有「AI 服务未连接」的黄色警告条说明原因。
 */
export function AiDebugHistoryCard({
  logs,
  failed,
  onPick,
  onOpenAll,
}: {
  logs: MatchLogRow[];
  failed: boolean;
  onPick: (query: string) => void;
  /** 打开「全部历史」抽屉 */
  onOpenAll?: () => void;
}) {
  const preview = dedupeMatchLogs(logs).slice(0, HISTORY_PREVIEW_COUNT);

  return (
    <Card>
      <CardHeader
        icon="history"
        title="最近匹配记录"
        subtitle="点击一条可把它的查询词填进上方输入框重新试跑"
        actions={
          onOpenAll ? (
            <button
              type="button"
              onClick={onOpenAll}
              className="flex items-center gap-1 rounded-full bg-surface-container px-space-md py-1 font-label-md text-label-md text-on-surface transition-colors hover:bg-surface-container-highest"
            >
              <span
                className="material-symbols-outlined text-[16px]"
                aria-hidden="true"
              >
                history
              </span>
              查看全部历史
            </button>
          ) : null
        }
      />
      {failed ? (
        <p className="mt-space-md font-body-sm text-body-sm text-on-surface-variant">
          匹配记录加载失败
        </p>
      ) : preview.length === 0 ? (
        <p className="mt-space-md font-body-sm text-body-sm text-on-surface-variant">
          暂无匹配记录
        </p>
      ) : (
        <ul className="mt-space-md flex flex-col gap-space-xs">
          {preview.map((log) => (
            <li key={log.id}>
              <button
                type="button"
                onClick={() => onPick(log.query)}
                className="flex w-full flex-wrap items-center justify-between gap-space-md rounded bg-surface-container-low p-space-sm text-left transition-colors hover:bg-surface-container"
              >
                <span className="min-w-0 truncate font-body-sm text-body-sm text-on-surface">
                  {log.query}
                </span>
                <span className="flex shrink-0 items-center gap-space-xs">
                  {/* ⚠️ 降级是**中性灰**而不是红色 —— 它是预期行为，不是故障 */}
                  <Badge tone="neutral" dot>
                    {log.degraded ? "纯结构化" : "AI 匹配"}
                  </Badge>
                  <span className="font-label-sm text-label-sm text-on-surface-variant tabular-nums">
                    {log.latencyMs} ms
                  </span>
                  <span className="font-label-sm text-label-sm text-on-surface-variant">
                    {new Date(log.createdAt).toLocaleString("zh-CN")}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/**
 * AI 服务**未连接**的全局警告条（用户 2026-12-10 指令）。
 *
 * ⚠️ **这是真实探测的结果**（后端打 AI 服务 `/health`），不是猜的。
 * ⚠️ **用黄色而不是红色** —— 它提示「当前是降级模式」，不是「系统坏了」。
 */
export function AiServiceOfflineBanner() {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-space-xs rounded bg-[#FEF3C7] px-space-lg py-space-md font-label-md text-label-md text-[#92400E]"
    >
      <span
        className="material-symbols-outlined text-[18px]"
        aria-hidden="true"
      >
        warning
      </span>
      AI 服务未连接，当前为纯结构化检索 —— 意图提取与理由生成都走了规则降级。
    </div>
  );
}
