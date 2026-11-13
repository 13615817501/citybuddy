# Change：检索管线（0003-retrieval-pipeline）

> **模块**：AI 找局纵切面 —— 自然语言 → 意图提取 → 三路召回 → RRF 融合 → 带理由的结果
> **能力域**：`activity-discovery`（行为规格已在 `0002-mvp-scope-convergence` 的增量中定义）
> **依赖**：`0002-mvp-scope-convergence`
> **排期**：W1 后半（D3–D7）

## Why

这是整个项目**信号密度最高**的一块，也是简历上最值钱的一段：

```
一句自然语言 → 意图被结构化 → 三路各召回一批 → RRF 融合 → 每个结果带一句人话理由
```

它同时证明了四件事：**懂检索**（混合召回 + RRF）、**懂 AI 工程**（结构化输出、幻觉防护、两级降级）、**懂评估**（评测集 + 三路对比数据）、**懂全栈**（契约、HTTP 边界、端到端打通）。

一条纵切面做扎实，比十个功能各做一半更能证明能力。

## What Changes

- **AI 服务**新增发现链路：`意图提取 → embedding → 三路召回 → RRF 融合 → 理由生成`，并实现两级降级
- **活动内容向量化**：发布后异步生成 embedding 落库，失败不影响发布
- **业务后端**新增 `POST /api/v1/discovery` 端点，转发到 AI 服务并返回带理由的结果
- **评测资产**：50 条评测集 + 三路策略对比表（纯 SQL / 纯向量 / 混合 RRF）+ Bad case 归因
- **可观测**：每次匹配记录查询词、意图、三路原始排名与分数、融合结果、降级标记、耗时

**Out of Scope（本次不做）**

- Rerank 重排（候选集小、收益未验证；先量出基线再决定）
- 向量索引（HNSW）—— Prisma 无法在 schema 中表达，手写 SQL 会让后续每次迁移都想删它；
  当前活动量百级，精确扫描够用。触发条件：活动量 > 1 万或语义通道 P95 > 50ms
- 向量库的独立服务（Chroma / Milvus / Qdrant）—— 见 `design.md` 的选型对比
- 查询改写 / HyDE / 多路查询扩展
- 个性化重排（用历史行为参与排序）

## Capabilities

### New Capabilities

- 无。

### Modified Capabilities

- `activity-discovery` —— 本 change 起先只做实现、不改行为规格（相关 Requirement 已在
  `0002-mvp-scope-convergence` 的增量中定义：候选白名单、理由事实校验、调用限流、空结果引导），
  由本 change 负责**实现**它们。
  **现并入「行政区划编码化」（原 `0003b-district-codes`）**，它改变了可观察行为
  （结构过滤维度、理由内容、降级排序），故在本 change 内补一份增量规格：
  见 [`specs/activity-discovery/spec.md`](specs/activity-discovery/spec.md)。

## Impact

- **受影响代码**：`apps/ai-service/app/services/`、`apps/ai-service/app/prompts/`、`apps/ai-service/app/schemas/`、
  `apps/api/src/modules/discovery/`、`packages/shared/src/contracts/activity.ts`
- **受影响端**：AI 服务 / API / 共享契约
- **数据变更**：`Activity.embedding`（已在 `0002` 的迁移中建立）开始写入数据；`MatchLog` 开始写入召回明细
- **破坏性变更**：无 —— 新增端点与内部实现

## Risks

| 风险                              | 影响             | 缓解                                                           |
| --------------------------------- | ---------------- | -------------------------------------------------------------- |
| D3 检查点未达成（意图提取没跑通） | 整周节奏被打乱   | 降级为「纯 SQL + LLM 生成理由」，向量通道后置到 W2             |
| 评测集先写后用会跑偏              | 对比数据不可信   | 先写 10 条跑通链路，再补到 50 条                               |
| 模型编造理由中的数值              | 用户被误导       | 候选 ID 白名单 + 理由数值事实校验，校验不过回退规则文案        |
| embedding 供应商在境内不可达      | 语义通道不可用   | 供应商可配置 + 一级降级到结构通道                              |
| 召回质量与预期差距大              | 面试时讲不出效果 | 如实报告对比数据（含"低数据量下纯向量未必更优"这种反直觉结论） |
