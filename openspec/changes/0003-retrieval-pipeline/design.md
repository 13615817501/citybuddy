# Design：检索管线（0003-retrieval-pipeline）

## Context

行为规格见 `0002-mvp-scope-convergence` 的 `activity-discovery` 增量与 `openspec/specs/activity-discovery/spec.md`。
本文件只讲**怎么实现**与**为什么这么选**。

当前状态：活动表为空（仅 2 条种子数据）、无向量、无 embedding 通道、AI 服务只有骨架。

## Goals / Non-Goals

**Goals:**

- 一条端到端可跑的链路：`自然语言 → 结构化意图 → 三路召回 → RRF → 带理由的结果`
- 产出**可量化**的四组对比数据（纯 dense / 纯 sparse / 纯 structured / 混合 RRF）—— 这是本模块的最终交付物
- 两级降级：AI 不可用不影响主流程
- 幻觉防护：候选白名单 + 理由数值事实校验

**Non-Goals:**

- 不做 Rerank、不做向量索引（HNSW）、不做独立向量库（理由见 proposal 的 Out of Scope）
- 不做中文分词扩展、不引入 BM25 现成库（理由见 D1.1）
- 不追求召回质量的最优解 —— 先建立**可测量的基线**

## Decisions

### D1：三路召回（dense / sparse / structured）+ RRF 融合

> **相对 `0002-mvp-scope-convergence`（已归档）的调整**：当时定的三路是「语义 / 结构 / 标签」。
> 实现时改为 **dense（语义）/ sparse（字面）/ structured（结构）**，原因是
> **标签/热度/信用分本质是重排信号（ranking signal）而非召回通道** —— 它们不产生候选集，
> 只在候选集内排序。放在 RRF 融合之后做加权更符合其性质，也更贴近检索领域的标准三路表述。

```
query
  ↓
[1] LLM 意图提取（tool use 约束结构化输出）
    → { category, district, date, budgetCents, vibe }
    +  同时生成 query 向量（一次 embedding 调用，按 query hash 缓存）
  ↓
[2] 三路并行召回（各取 top 50）
    dense  语义通道  pgvector 余弦相似度      ORDER BY embedding <=> $q
    sparse 字面通道  BM25（应用层实现，见 D1.1）  标题+描述+标签的稀疏检索
    structured 结构通道  SQL 精确过滤        WHERE category/district/date/budget
  ↓
[3] RRF 融合   score = Σ 1/(k + rank_i)，k=60
  ↓
[4] 热度/信用加权（融合后的重排，不是独立通道）
    同分时按 报名人数 desc、局长信用分 desc
  ↓
[5] LLM 生成理由（候选 ID 白名单 + 数值事实校验）
  ↓
  结果 + 降级标记 + 三路原始排名与分数（写入 MatchLog）
```

- **为什么是 RRF 而不是加权求和**：加权求和要先给三路定权重（dense 0.5 / sparse 0.3 / structured 0.2？），而权重依赖数据分布、随数据量漂移。**RRF 只看排名不看分数，无参数、天然鲁棒**，是主流检索系统的标准做法（Elasticsearch / Vespa / Weaviate 的 hybrid 检索都是 dense + sparse + filter 的组合）。等有了对比数据，再决定要不要换成加权。
- **k=60 的来由**：RRF 的经验值，让 top1 与 top10 的贡献差异不至于被过度放大；取值敏感度低，不值得在 MVP 阶段调参（会在 ADR 里记下这个取舍）。
- **备选 A：只用结构通道**。工程最简，但丢掉了 PRD 承诺的「混合检索」，也丢掉最具说服力的评测素材。**不采纳**。
- **备选 B：只有 dense + structured 两路**。少一路实现，但丢掉 sparse 这一路与 dense 互补的能力（专有名词、精确词），也让「dense vs sparse 谁强」这组对比数据无法产出。**不采纳**。

#### D1.1：sparse 通道用应用层 BM25，不用 PostgreSQL 全文检索

```
score(D, Q) = Σ  IDF(q) · ( f(q,D)·(k1+1) ) / ( f(q,D) + k1·(1-b+b·|D|/avgdl) )

IDF(q) = ln( (N - n(q) + 0.5) / (n(q) + 0.5) + 1 )
k1 ≈ 1.2 ~ 2.0（词频饱和），b ≈ 0.75（长度归一）
```

- **为什么不用 PG 全文检索（`to_tsvector` + GIN）**：**中文分词**是拦路虎。
  `simple` 分词器按空白切分，中文整句会变成单个 token，全文检索对中文基本不可用；
  要真正可用需 `zhparser` / `pg_jieba` / `pgroonga` 等需编译安装的扩展，
  托管 PG（Neon / Supabase）是否支持、能否装上都未验证 —— **4 周的项目不该赌这个**。
- **为什么自己实现而不是用现成库**：BM25 公式本身 ~40 行、零依赖，且**可解释**（面试能讲清每个参数）。
  当前语料规模（百级）内存计算是毫秒级；到百万级再换 PG 全文索引或 Elasticsearch，
  这条演进路径会写进 ADR —— 「知道什么时候该换」本身就是信号。
- **副作用（好的）**：不需要给数据库加 `tsvector` 列与 GIN 索引，**省掉一次 schema 迁移**。
- **代价**：分词质量低于专业中文分词器。词频统计与 IDF 在这个量级下够用，但要在报告里如实说明。

### D2：为什么 pgvector 而不是独立向量库

|            | pgvector                          | Chroma / Milvus / Qdrant       |
| ---------- | --------------------------------- | ------------------------------ |
| 运维       | 复用已有 PG，无新增服务           | 多一个进程要装、要升级、要备份 |
| 事务       | 活动记录与 embedding **同一事务** | 跨服务无分布式事务，需补偿     |
| 双语言访问 | TS 与 Python 都用同一套 SQL       | 客户端按语言分裂               |
| 结构过滤   | 与语义检索同层，SQL 表达力强      | 过滤表达力弱于 SQL             |
| 水平扩展   | 受单机 PG 限制                    | 独立扩展                       |

- **决策理由是「事务一致性」而非性能**：活动发布与 embedding 写入必须原子。
- **代价**：放弃了独立向量库的水平扩展能力。触发重新评估的条件已写进 proposal 的 Out of Scope。

### D3：Embedding 供应商可配置

Anthropic 不提供 embedding。走 **OpenAI 兼容接口**，`base_url` + 模型名由环境变量决定：

```
EMBEDDING_BASE_URL / EMBEDDING_API_KEY / EMBEDDING_MODEL / EMBEDDING_DIM
```

- 默认指向国内可直连的通义系服务（换 OpenAI 只改一个变量）。
- **维度必须与数据库列一致**（`vector(1024)`），改维度需要迁移 —— 这是配置项而非随意可调项的原因。

### D4：幻觉防护的两道闸

```
闸一  候选 ID 白名单
      模型返回的 activityId 不在候选集合内 -> 直接丢弃
      （防止模型凭空编造活动）

闸二  理由数值事实校验
      理由中出现的数值（价格/距离/人数）必须能在候选数据中找到
      找不到 -> 回退规则文案（由数据模板拼出，不经 LLM）
```

- **为什么两道都要**：闸一挡"编造活动"，闸二挡"编造属性"。前者更致命，但后者更隐蔽 —— 活动是真的、价格是假的，用户照着去会被坑。

### D5：两级降级

```
一级  embedding 不可用/超时  -> 退到 sparse + structured 两路（保留 LLM 理由生成）
二级  AI 服务整体不可用/5s 超时 -> 业务后端直接返回 structured 条件筛选结果
```

- **为什么 embedding 与 LLM 分开降级**：embedding 挂了不影响"生成理由"这件事的价值（理由仍能基于 sparse/structured 的结果生成）；反之 LLM 挂了，dense/sparse 的召回结果仍然可用。**一刀切降级会丢掉本可以保留的能力。**
- 二级降级时（AI 完全不可用）只剩 structured 一路，此时**必须靠它守住硬约束**，也是无解判定的最后一道防线。
- 两种降级都要在响应里标记 `degraded=true`，并写入 MatchLog —— 这是"降级率"看板的数据源。

## Risks / Trade-offs

- **评测集与实现同期写，可能有偏**：先写 10 条跑通链路再补到 50 条，降低返工
- **纯向量在低数据量下可能不如纯 SQL**：这是**预期中的结论**，如实写进对比表；它恰恰证明我们用数据做了决策
- **Prompt 调优没有基准**：评测集就是基准；每次改 prompt 前后各跑一次并对比

## Open Questions

- 冷启动阈值取多少个候选（5 / 10 / 20）？—— 待评测数据出来后再定，暂用 10
- 是否需要按用户偏好标签对融合结果重排？—— MVP 不做，先看基线
