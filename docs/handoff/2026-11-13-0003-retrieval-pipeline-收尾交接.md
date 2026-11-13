# 0003-retrieval-pipeline 收尾交接（2026-11-13）

> ## ⚠️ 本单已作废 —— 0003 已于 2026-11-13 归档
>
> 下面的 §1 执行顺序**全部做完了**：4.6 阈值可配、6.4 限流、4.1/6.1 单测、7.5 bad case 归因、
> 4.5/4.7 排序信号、7.3 改为「有意不做」、tasks 勾完 → validate → 归档 → 更新 roadmap。
>
> **本单 §3 有一条结论已被推翻**：「dense 召回强、排序弱（MRR 0.247）」——
> 真因是 dense 的 SQL **少了一个 `ORDER BY`**，不是向量排序能力弱。
> 补上之后 dense 的 MRR **0.731**（召回一点没变）。详见
> [`docs/notes/bad-cases-0003.md`](../notes/bad-cases-0003.md) 案例 1 与
> [`docs/notes/pitfalls.md`](../notes/pitfalls.md)。
>
> **下一个模块**：`pnpm plan` 会指路（当前是 `0004a-login-and-account`）。
> 0003 的规格与决策在 `openspec/specs/activity-discovery/spec.md` 与
> `openspec/changes/archive/2026-11-13-0003-retrieval-pipeline/design.md` —— **不需要**再写交接单。

**状态**：分支 `feat/0003-retrieval-pipeline`，工作区 干净，未推送。
**下一步第一件事**：把冷启动阈值从硬编码挪到配置（4.6）—— 主规格已有该 Scenario，**不做就不能归档**。

## 1. 执行顺序

1. 4.6 阈值可配 → 挪到 `DISCOVERY_COLD_START_THRESHOLD`（默认 5）
2. 6.4 限流（**带白名单**：运营号 / 开发环境不受限）→ 超限走条件筛选 + `degraded=true`
3. 补单测 4.1（dense 通道）、6.1（一级降级）
4. 7.5 bad case 归因 ≥5 例 → 写入 `docs/notes/`
5. 4.5 热度信用同分重排 + 4.7 结构通道内部排序（**无解闸门已做**）
6. 7.3 改成「有意不做」；完成定义里 Swagger 与 `docs/eval/` 两条改成显式说明
7. 勾完 tasks → `openspec validate 0003-retrieval-pipeline --type change` → `/opsx:archive 0003-retrieval-pipeline` → 更新 roadmap 状态

**这 7 步都不需要 Anthropic key**（评测走规则版意图提取，限流与单测不碰 LLM）—— key 不挡归档。

## 2. 6 条别改回去（踩过的 / 预防性的，标清）

1. **别用 tsx / esbuild 跑 Nest**（踩过）：DI 依赖 `emitDecoratorMetadata`，esbuild 不支持 → 报出来的错像守卫的锅。codegen 脚本已改成跑编译产物。
2. **别去掉「结构过滤无区分度时 dense 不算命中」这个闸门**（踩过）：去掉后无解误召回 0/3 → 36/3，搜「想找人教我游泳」会看到满屏运动活动。
3. **别让评测脚本在取不到查询向量时继续跑**（踩过）：会产出一行看起来正常的假数字。现在取不到向量**直接报错退出**。
4. **别把「`/discovery` 返回带理由的活动列表」说成「小程序里已经能用了」**（预防，未踩）：端点通了，但**还没有任何界面消费它** —— C 端页面在 0008a/0008b。
5. **别为让 dense 的 Recall 好看去调 RRF 权重**（预防，未踩）：dense 的问题是**排序弱**不是召回弱，调权重解决不了排序。
6. **别信「`max_length=256` 所以批量安全」这种推断**（踩过）：那是**我们 API** 的上限；通义系 `text-embedding-v3` 一次最多 10 条。

## 3. 易错点

- dense 之前那行 **0.120 测的是空通道**（评测脚本从没给 query 向量化），真实 **Recall@10 = 0.880**；且**召回强、排序弱**（MRR 0.247）⇒ dense 用来扩召回，不用来定头部排序 → 详见 `evals/README.md`「基线 3」
- 纯向量单独用不可行（54/3 误召回）→ 它的价值是**在结构约束内扩召回**，不是独立召回
- 行政区划：过滤比的是**编码**不是中文名；「临港」是功能区，归 `310115` → 详见 `design.md` D6
- 上游的非 2xx 要把**响应体**也记进日志（限制藏在 body 里）→ 详见 `docs/notes/pitfalls.md`

## 4. 环境 / 启动坑

- Docker Desktop 没起 → 数据库连不上（P1001）：先起它，再 `docker compose up -d` → 详见 `docs/notes/pitfalls.md`
- AI 服务端口是 **8765**（8000 被 Chroma 占）→ 启动 API 时带 `AI_SERVICE_URL=http://localhost:8765`
- 详细见 `docs/notes/pitfalls.md`（顶部有「已推翻」标记，先读再排查）

## 5. 外部依赖（缺了会阻塞演示）

- `ANTHROPIC_API_KEY`：当前这把在 Anthropic 直连下被拒（`x-api-key` 与 `Authorization: Bearer` 两种头都试过，绕开我们全部代码直连也一样）。**不阻塞归档** —— 意图提取与理由生成走规则降级（`degraded=true`），评测也跑规则版。用户的处理方向是**接中转服务**，体检脚本已就绪：`cd apps/ai-service && uv run python scripts/check_llm.py`（验连通 → **支不支持 tool use** → 模型名对不对）
- `EMBEDDING_API_KEY`：**✅ 可用**，向量已回填 19/19，dense 通道有真实数据
- `.env`：`EMBEDDING_MODEL` 重复定义两次，后者生效 —— 顺手删掉第一个，免得误导

## 6. 参考索引（不重抄，只指路）

- 方案与取舍：`design.md` D1（召回架构）、D4（幻觉防护两道闸）、D6（编码化 + 为什么本期不做精确距离）
- 规格增量：`specs/activity-discovery/spec.md`（MODIFIED×3 + ADDED×1，含 P1 精确距离升级路径）
- 坑与误诊：`docs/notes/pitfalls.md`（含「已推翻」标记）
- 任务清单：`tasks.md` 4.1 / 4.5 / 4.6 / 4.7 / 6.1 / 6.4 / 7.3 / 7.5 + 完成定义
- 评测口径与对比表：`evals/README.md`（术语对照表在末尾）
- 路线图三层与 12/01 口径：`docs/plan/roadmap.md`
