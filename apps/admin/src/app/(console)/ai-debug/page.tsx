import { redirect } from "next/navigation";
import type { AiDebugEvalSnapshot } from "@citybuddy/shared";
import { Badge, Card, CardHeader } from "@citybuddy/ui";
import { apiFetch, ApiError } from "@/lib/api";
import { adminPaths } from "@/lib/paths";
import { AiDebugConsole } from "./ai-debug-console";
import type { MatchLogRow } from "./ai-debug-view";

/**
 * AI 意图检索调试台（设计稿 B06 · `0010a`）。
 *
 * **只读**：运营输入一句自然语言，看到意图、各路召回、融合分与理由的真实数字。
 * 试跑不写匹配日志、不消耗限流额度、不带用户上下文；检索算法本身一行未改。
 *
 * ⚠️ 设计稿画了但契约里没有的维度（置信度 / 细分类目 / 坐标半径 / 距离 / 社交氛围 /
 * 独立信用通道 / 敏感词拦截率 / 索引类型 / P99）**一律不显示** —— 契约里没有字段，
 * 页面就没有渲染分支。
 *
 * ⚠️ 布局遵循 `harness/conventions/b-end-layout.md` §2.1：自然流、无固定高度、
 * 无 `overflow-y-auto`，页面级唯一滚动条由 body 产生。
 */
export default async function AiDebugPage() {
  let evalSnapshot: AiDebugEvalSnapshot | null = null;
  let evalFailed = false;
  let logs: MatchLogRow[] = [];
  let logsFailed = false;
  // ⚠️ **AI 服务是否连通**：真实探测（后端打 AI 服务 `/health`）。
  // 探测失败就当作「不可用」→ 页面显示黄色警告条。
  // ⚠️ **不猜**：靠「最近一次请求有没有降级」去猜会误报（AI 刚起、还没被调用过时）。
  let aiAvailable = false;

  try {
    evalSnapshot = await apiFetch<AiDebugEvalSnapshot | null>(
      adminPaths.aiDebugEval,
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/login");
    evalFailed = true;
  }

  try {
    logs = await apiFetch<MatchLogRow[]>(adminPaths.aiDebugLogs);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/login");
    logsFailed = true;
  }

  try {
    const status = await apiFetch<{ available: boolean }>(
      adminPaths.aiDebugAiStatus,
    );
    aiAvailable = status.available === true;
  } catch {
    // 探测失败 = 不可用（显示警告条），不阻断页面
    aiAvailable = false;
  }

  return (
    <>
      {/* 横幅 */}
      <Card>
        <CardHeader
          icon="neurology"
          title="AI 意图检索调试台"
          subtitle="输入一句自然语言，看意图提取、结构过滤约束候选集、稀疏与稠密两路召回、RRF 融合打分与匹配理由的真实数字。试跑不写日志、不占限流额度。"
          actions={
            <Badge tone="primary" dot>
              混合检索在线
            </Badge>
          }
        />
      </Card>

      <AiDebugConsole
        evalSnapshot={evalSnapshot}
        evalFailed={evalFailed}
        logs={logs}
        logsFailed={logsFailed}
        aiAvailable={aiAvailable}
      />
    </>
  );
}
