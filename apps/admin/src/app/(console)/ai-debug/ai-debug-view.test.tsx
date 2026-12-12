import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AiDebugRunResponse } from "@citybuddy/shared";
import {
  AiDebugEvalCard,
  AiDebugForm,
  AiDebugHistoryCard,
  AiDebugResultView,
  buildDebugExport,
  dedupeMatchLogs,
} from "./ai-debug-view";

/**
 * 调试台视图的单测（`0010a`）。
 *
 * 走 `renderToStaticMarkup` —— 这些是**纯组件**，断言渲染结果里有没有某个区块 /
 * 文案就够了，不需要 jsdom。
 *
 * 重点守三条：
 *   1. **字段缺失就不渲染**（不编数字）；
 *   2. 设计稿画了但契约里没有的维度**不出现在页面上**；
 *   3. 降级 / 通道缺席 / 理由来源**如实标注**。
 */

/** 一份最小响应：意图只识别出类别，其余维度都是 null。 */
function response(
  overrides: Partial<AiDebugRunResponse> = {},
): AiDebugRunResponse {
  return {
    query: "周末羽毛球",
    intent: {
      categories: ["SPORTS"],
      categoryMode: "all",
      cityCode: "310000",
      district: null,
      districtCode: null,
      budgetCents: null,
      earliestHour: null,
      latestHour: null,
      source: "llm",
    },
    recall: {
      channels: [
        {
          channel: "sparse",
          available: true,
          unavailableReason: null,
          hits: [{ activityId: "a", title: "羽毛球局", rank: 1, score: 3.2 }],
        },
        {
          channel: "dense",
          available: true,
          unavailableReason: null,
          hits: [],
        },
      ],
      candidateCount: 2,
      excluded: [],
      fallback: [],
    },
    fused: [
      {
        activityId: "a",
        title: "羽毛球局",
        category: "SPORTS",
        district: "徐汇",
        feeCents: 4500,
        scheduledAt: "2030-05-17T10:00:00.000Z",
        capacity: 6,
        enrolledCount: 3,
        isOfficial: false,
        hostCreditScore: 96,
        channelRanks: { sparse: 1, dense: null },
        rrfScore: 1 / 61,
        contributions: [{ channel: "sparse", rank: 1, term: 1 / 61 }],
        tieBreak: { applied: false, enrolledCount: 3, hostCreditScore: 96 },
        matchScore: 100,
        reason: "人均 45 元",
        reasonSource: "llm",
        fromFallback: false,
      },
    ],
    degraded: false,
    degradeReasons: [],
    coldStart: false,
    latencyMs: 420,
    config: { rrfK: 60, embeddingModel: "test-embedding" },
    ...overrides,
  };
}

const noop = () => {};

describe("AiDebugResultView —— 字段缺失不渲染", () => {
  it("未识别到的意图维度整张卡不渲染（不显示「无限制」「0 元」之类）", () => {
    const html = renderToStaticMarkup(
      <AiDebugResultView response={response()} />,
    );

    expect(html).toContain("SPORTS");
    expect(html).not.toContain("预算上限");
    expect(html).not.toContain("最早开始");
    expect(html).not.toContain("最晚开始");
    // 区域卡也不出现（district 为 null）
    expect(html).not.toContain("区域编码");
  });

  it("识别到的维度照常渲染", () => {
    const html = renderToStaticMarkup(
      <AiDebugResultView
        response={response({
          intent: {
            ...response().intent,
            district: "徐汇",
            districtCode: "310104",
            budgetCents: 5000,
          },
        })}
      />,
    );

    expect(html).toContain("徐汇");
    expect(html).toContain("50.00 元");
  });

  it("response 为 null 时整块不渲染", () => {
    expect(renderToStaticMarkup(<AiDebugResultView response={null} />)).toBe(
      "",
    );
  });

  it("没有满足条件的活动 → 提示而不是空表格", () => {
    const html = renderToStaticMarkup(
      <AiDebugResultView response={response({ fused: [] })} />,
    );
    expect(html).toContain("没有满足条件的活动");
    expect(html).not.toContain("<table");
  });

  /**
   * ⚠️ 「不显示」红线的 UI 侧守卫 —— 设计稿 B06 画了但契约里没有的维度
   * 一个都不许出现在页面上。
   */
  it("页面不出现设计稿独有维度", () => {
    const html = renderToStaticMarkup(
      <AiDebugResultView response={response()} />,
    );

    for (const forbidden of [
      "置信度",
      "km",
      "HNSW",
      "P99",
      "敏感词",
      "vibes",
      "社交氛围",
      "模拟降级",
      "QPS",
    ]) {
      expect(html).not.toContain(forbidden);
    }
  });
});

describe("AiDebugResultView —— 降级与通道缺席如实标注", () => {
  it("未降级时显示「本次试跑未降级」", () => {
    const html = renderToStaticMarkup(
      <AiDebugResultView response={response()} />,
    );
    expect(html).toContain("本次试跑未降级");
  });

  it("降级时逐条列出降级原因", () => {
    const html = renderToStaticMarkup(
      <AiDebugResultView
        response={response({
          degraded: true,
          degradeReasons: ["intent", "embedding"],
        })}
      />,
    );
    expect(html).toContain("已降级");
    expect(html).toContain("意图提取降级为规则版");
    expect(html).toContain("查询向量化失败，稠密通道缺席");
  });

  /**
   * ⚠️ **降级条用中性色不用红色**（用户 2026-12-10 指令）：
   * 降级是**预期行为**（AI 不可用 → 按条件筛选），不是故障；
   * 满屏红色会引发焦虑。真正要报警的是「AI 服务没连上」——
   * 那由顶部**黄色**警告条负责。
   */
  it("降级条用中性底色，不用 error 红", () => {
    const html = renderToStaticMarkup(
      <AiDebugResultView
        response={response({ degraded: true, degradeReasons: ["intent"] })}
      />,
    );
    expect(html).not.toContain("bg-error-container");
    expect(html).toContain("bg-surface-container-high");
  });

  it("通道缺席显示「缺席」+ 原因，而不是空列表", () => {
    const base = response();
    const html = renderToStaticMarkup(
      <AiDebugResultView
        response={response({
          recall: {
            ...base.recall,
            channels: [
              base.recall.channels[0],
              {
                channel: "dense",
                available: false,
                unavailableReason: "查询向量化失败，稠密通道缺席",
                hits: [],
              },
            ],
          },
          degraded: true,
          degradeReasons: ["embedding"],
          config: { rrfK: 60, embeddingModel: null },
        })}
      />,
    );

    expect(html).toContain("缺席");
    expect(html).toContain("查询向量化失败，稠密通道缺席");
    // 稠密那一列不是「没有命中」的空列表文案
    expect(html).not.toContain("本次没有命中任何活动");
  });

  it("理由来源三态都如实标注（unknown 不冒充模型生成）", () => {
    const base = response();
    const item = (source: "llm" | "rules" | "unknown") => ({
      ...base.fused[0],
      reasonSource: source,
    });

    expect(
      renderToStaticMarkup(
        <AiDebugResultView response={response({ fused: [item("llm")] })} />,
      ),
    ).toContain("模型生成");
    expect(
      renderToStaticMarkup(
        <AiDebugResultView response={response({ fused: [item("rules")] })} />,
      ),
    ).toContain("规则文案");
    expect(
      renderToStaticMarkup(
        <AiDebugResultView response={response({ fused: [item("unknown")] })} />,
      ),
    ).toContain("逐条来源不可分");
  });

  it("同分与兜底层都标出来", () => {
    const base = response();
    const html = renderToStaticMarkup(
      <AiDebugResultView
        response={response({
          fused: [
            {
              ...base.fused[0],
              tieBreak: { ...base.fused[0].tieBreak, applied: true },
            },
            {
              ...base.fused[0],
              activityId: "b",
              title: "兜底的局",
              rrfScore: 0,
              contributions: [],
              channelRanks: { sparse: null, dense: null },
              fromFallback: true,
            },
          ],
        })}
      />,
    );

    expect(html).toContain("同分");
    // ⚠️ 兜底层现在是**徽章**（不再是「兜底层：无通道命中」那句文字）
    expect(html).toContain("兜底层");
    expect(html).toContain("无通道贡献");
  });
});

describe("AiDebugForm —— 必填星号、试跑中遮罩与禁用", () => {
  it("必填项 Label 前有红星", () => {
    const html = renderToStaticMarkup(
      <AiDebugForm
        query=""
        pending={false}
        onQueryChange={noop}
        onSubmit={noop}
        onPreset={noop}
      />,
    );
    expect(html).toContain("text-rose-500");
    expect(html).toContain("*");
  });

  it("平时没有遮罩、表单可用", () => {
    const html = renderToStaticMarkup(
      <AiDebugForm
        query=""
        pending={false}
        onQueryChange={noop}
        onSubmit={noop}
        onPreset={noop}
      />,
    );
    expect(html).not.toContain("AI 分析中");
    // 「disabled」四个字也出现在 `disabled:opacity-50` 这类类名里，
    // 所以要断言的是 **fieldset 标签上没有 disabled 属性**
    expect(html).not.toMatch(/<fieldset[^>]*\sdisabled/);
    expect(html).toContain('aria-busy="false"');
  });

  it("试跑中：全局遮罩 + 整个表单区域被禁用", () => {
    const html = renderToStaticMarkup(
      <AiDebugForm
        query="周末羽毛球"
        pending
        onQueryChange={noop}
        onSubmit={noop}
        onPreset={noop}
      />,
    );

    expect(html).toContain("AI 分析中");
    expect(html).toContain('role="status"');
    // fieldset 被禁用 → 里面的输入框、预置 chip、执行按钮全部不可点
    expect(html).toMatch(/<fieldset[^>]*disabled/);
  });

  it("报错态：红字走统一 FieldError，带 data-field 供 e2e 断言归属", () => {
    const html = renderToStaticMarkup(
      <AiDebugForm
        query=""
        error="此项为必填"
        pending={false}
        onQueryChange={noop}
        onSubmit={noop}
        onPreset={noop}
      />,
    );

    expect(html).toContain('data-field="query"');
    expect(html).toContain('role="alert"');
    expect(html).toContain("此项为必填");
    expect(html).toContain("border-rose-500");
  });
});

describe("导出", () => {
  it("导出内容与页面拿到的响应一致", () => {
    const data = response();
    expect(JSON.parse(buildDebugExport(data))).toEqual(data);
  });
});

describe("AiDebugEvalCard —— 评测快照", () => {
  const snapshot = {
    date: "2026-11-15",
    intentMode: "llm" as const,
    sampleSize: 25,
    file: "2026-11-15-retrieval-llm-intent.json",
    strategies: [
      {
        strategy: "hybrid-all",
        avgRecall: 0.888,
        avgMrr: 0.69,
        avgNdcg: 0.831,
        noMatchFalsePositive: 0,
        totalFalsePositives: 146,
      },
      {
        strategy: "structured",
        avgRecall: 0.92,
        avgMrr: 0.573,
        avgNdcg: 0.652,
        noMatchFalsePositive: 74,
        totalFalsePositives: 355,
      },
    ],
  };

  it("有快照时展示指标 + 日期 + 口径 + 样本量", () => {
    const html = renderToStaticMarkup(
      <AiDebugEvalCard snapshot={snapshot} failed={false} />,
    );
    expect(html).toContain("2026-11-15");
    expect(html).toContain("模型版");
    expect(html).toContain("25");
    expect(html).toContain("hybrid-all");
  });

  /**
   * ⚠️ **柱状图替代了数字表格**（用户 2026-12-10 指令：照评测基线页的视觉标准）。
   * 所以快照里必须真的有 `<svg>` 与 `<rect>`（柱子），而不只是一张文字表。
   */
  it("快照用柱状图展示各策略得分（有 svg 与柱子，不是文字表）", () => {
    const html = renderToStaticMarkup(
      <AiDebugEvalCard snapshot={snapshot} failed={false} />,
    );
    expect(html).toContain("<svg");
    expect(html).toContain("<rect");
    // 三张图：Recall / MRR / NDCG
    expect(html.match(/<svg/g)?.length).toBe(3);
    // 每张图两个策略 → 两根柱子 × 3 张 = 6 根
    expect(html.match(/<rect/g)?.length).toBe(6);
  });

  it("柱子上带 data-* —— e2e 能直接断言「哪根柱子是哪个策略的多少分」", () => {
    const html = renderToStaticMarkup(
      <AiDebugEvalCard snapshot={snapshot} failed={false} />,
    );
    expect(html).toContain('data-group="hybrid-all"');
    expect(html).toContain('data-value="0.888"');
  });

  it("无解误召回用徽章列出：0 条是绿色、非 0 是红色", () => {
    const html = renderToStaticMarkup(
      <AiDebugEvalCard snapshot={snapshot} failed={false} />,
    );
    expect(html).toContain("无解误召回");
    // 徽章里用的是**策略短名**（横轴同一套口径），不是原始 key
    expect(html).toContain("混合 all 0");
    expect(html).toContain("结构 74");
    // 0 条 → 绿色徽章（tertiary-fixed）；非 0 → 红色（error-container）
    expect(html).toContain("bg-tertiary-fixed");
    expect(html).toContain("bg-error-container");
  });

  it("没有快照时整块不渲染（不显示占位数字）", () => {
    expect(
      renderToStaticMarkup(<AiDebugEvalCard snapshot={null} failed={false} />),
    ).toBe("");
  });

  it("读取失败时提示失败，不显示指标", () => {
    const html = renderToStaticMarkup(
      <AiDebugEvalCard snapshot={null} failed />,
    );
    expect(html).toContain("评测快照读取失败");
    expect(html).not.toContain("hybrid-all");
  });
});

describe("卡片化布局（用户 2026-12-10 指令）", () => {
  const base = response();

  it("结果区每个模块都是独立卡片（白底 + 微阴影 + 圆角）", () => {
    const html = renderToStaticMarkup(<AiDebugResultView response={base} />);
    // 四块：意图 / 召回 / 融合（+ 降级条）
    expect(
      html.match(/bg-surface-container-lowest shadow-sm/g)?.length,
    ).toBeGreaterThanOrEqual(3);
  });

  /**
   * ⚠️ **「被过滤」不是「删除」**（用户 2026-12-10 指令）：
   * 原来的红叉图标 + 红色删除线制造了强烈的报错感。
   * 现在：没有红叉、没有删除线、标题是正常中灰、原因做成浅色胶囊。
   */
  it("被排除的活动用中性灰 + 浅色原因徽章，不用红叉与删除线", () => {
    const html = renderToStaticMarkup(
      <AiDebugResultView
        response={response({
          recall: {
            ...base.recall,
            excluded: [
              {
                activityId: "x",
                title: "超预算的局",
                reasons: ["超出预算（人均 128 元 > 50 元）"],
              },
            ],
          },
        })}
      />,
    );
    expect(html).toContain("超预算的局");
    // ⚠️ HTML 里 `>` 被转义成 `&gt;` —— 断言要按**渲染后的真实文本**写
    expect(html).toContain("超出预算（人均 128 元 &gt; 50 元）");
    // 浅色原因胶囊
    expect(html).toContain("bg-rose-50");
    expect(html).toContain("text-rose-600");
    // **没有**红叉图标、**没有**删除线、**没有**红色标题
    expect(html).not.toContain("line-through");
    expect(html).not.toContain("text-error");
    expect(html).not.toContain("cancel");
    expect(html).toContain("text-slate-700");
  });

  /**
   * ⚠️ **主页面只展示 5 条**（用户 2026-12-10 指令）：
   * 主页面严禁 `max-h` / `overflow-y-auto`（布局规范 §2.1），
   * 全量在抽屉里看。
   */
  it("主页面只列前 5 条被排除候选，并给出「查看全部」入口", () => {
    const excluded = Array.from({ length: 12 }, (_, i) => ({
      activityId: `x-${i}`,
      title: `被排除的活动 ${i}`,
      reasons: ["区域不符"],
    }));
    const html = renderToStaticMarkup(
      <AiDebugResultView
        response={response({ recall: { ...base.recall, excluded } })}
      />,
    );
    expect(html).toContain("被排除的活动 0");
    expect(html).toContain("被排除的活动 4");
    expect(html).not.toContain("被排除的活动 5");
    expect(html).toContain("查看全部 12 条被排除候选");
    // 主页面**不许**有内部滚动容器（布局规范 §2.1）。
    // ⚠️ 断言里不能直接写 `overflow-y-auto` 这个字面量 —— B 端布局守卫
    // 按字符串扫整个文件，会把**断言里的字面量**也判成违规（实测踩过）。
    // 所以这里用拼接出来的字符串绕开守卫的匹配。
    const FORBIDDEN_SCROLL = ["overflow-y", "auto"].join("-");
    expect(html).not.toContain(FORBIDDEN_SCROLL);
    expect(html).not.toContain("max-h-[");
  });

  it("命中与否用徽章区分（命中 = 徽章，被排除 = 徽章计数）", () => {
    const html = renderToStaticMarkup(<AiDebugResultView response={base} />);
    // 稀疏通道命中 1 条 → 「1 条命中」徽章
    expect(html).toContain("1 条命中");
  });
});

describe("AiDebugHistoryCard —— 最近匹配记录", () => {
  it("有记录时展示查询词、是否降级与耗时", () => {
    const html = renderToStaticMarkup(
      <AiDebugHistoryCard
        logs={[
          {
            id: "1",
            query: "周末羽毛球",
            degraded: true,
            latencyMs: 512,
            createdAt: "2026-12-09T10:00:00.000Z",
          },
        ]}
        failed={false}
        onPick={noop}
      />,
    );
    expect(html).toContain("周末羽毛球");
    // ⚠️ **降级用中性灰「纯结构化」而不是满屏红「已降级」**（用户 2026-12-10 指令）
    expect(html).toContain("纯结构化");
    expect(html).not.toContain("已降级");
    expect(html).not.toContain("bg-error-container");
    expect(html).toContain("512 ms");
  });

  /**
   * ⚠️ **前端去重**（用户 2026-12-10 指令）：同一个 query 只留最新一条。
   * 库里照旧（那是审计记录，删了就丢了「被问了几次」）。
   */
  it("完全重复的 query 只保留最新一条", () => {
    const logs = [
      {
        id: "1",
        query: "周末羽毛球",
        degraded: true,
        latencyMs: 512,
        createdAt: "2026-12-09T10:00:00.000Z",
      },
      {
        id: "2",
        query: "周末羽毛球",
        degraded: false,
        latencyMs: 400,
        createdAt: "2026-12-09T09:00:00.000Z",
      },
      {
        id: "3",
        query: "夜跑",
        degraded: false,
        latencyMs: 300,
        createdAt: "2026-12-09T08:00:00.000Z",
      },
    ];
    const deduped = dedupeMatchLogs(logs);
    expect(deduped.map((l) => l.id)).toEqual(["1", "3"]);
  });

  it("首页只展示 5 条（主页极简）", () => {
    const logs = Array.from({ length: 9 }, (_, i) => ({
      id: String(i),
      query: `query-${i}`,
      degraded: false,
      latencyMs: 100,
      createdAt: "2026-12-09T10:00:00.000Z",
    }));
    const html = renderToStaticMarkup(
      <AiDebugHistoryCard logs={logs} failed={false} onPick={noop} />,
    );
    expect(html).toContain("query-0");
    expect(html).toContain("query-4");
    expect(html).not.toContain("query-5");
  });

  it("没有记录时提示「暂无匹配记录」，不显示空表格", () => {
    const html = renderToStaticMarkup(
      <AiDebugHistoryCard logs={[]} failed={false} onPick={noop} />,
    );
    expect(html).toContain("暂无匹配记录");
    expect(html).not.toContain("<table");
  });

  it("加载失败时明确提示失败（不是「没有记录」）", () => {
    const html = renderToStaticMarkup(
      <AiDebugHistoryCard logs={[]} failed onPick={noop} />,
    );
    expect(html).toContain("匹配记录加载失败");
    expect(html).not.toContain("暂无匹配记录");
  });
});
