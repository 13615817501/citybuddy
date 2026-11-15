# harness/evals — 代理行为评测

> Prompt 和技能（Skill）也是代码，会腐化。本目录定义"什么叫做得对"，让 prompt 改动可被验证。

## 三类评测

| 类型           | 测什么                                     | 触发时机                                         |
| -------------- | ------------------------------------------ | ------------------------------------------------ |
| `cases/*.json` | 任务型：给一个任务，看代理是否走了正确流程 | 改了 skill / 角色卡后                            |
| `rubric.json`  | 评分标准：怎么算通过                       | 维护评测集时                                     |
| `ai-quality/`  | AI 输出质量：prompt / 模型改版的 A/B       | 改了 `apps/ai-service/app/prompts/**` 或换了模型 |

## AI 输出质量口径（ai-quality）

> 与检索评测（[`evals/README.md`](../../evals/README.md)）是**两套尺子**：
> 那边量**召回与排序**（Recall@10 / MRR / NDCG@10），
> 这边量**生成内容本身的质量** —— 尤其是**理由生成**。

### 必测指标：degraded 率（幻觉防护触发率）

`apps/ai-service/app/services/reason.py` 的 `_check_reason` 是 PRD「幻觉防护」的落点：
理由里出现的任何数字，必须能在候选数据里核对上；对不上就**丢掉这条理由、退回规则文案**，
并把该次响应标成 `degraded=true`。

**所以 `degraded` 率 = 模型写理由时被守卫挡掉的占比**，它是**模型数字纪律的刻度**：

| 现象                                          | 含义                                                   |
| --------------------------------------------- | ------------------------------------------------------ |
| degraded 率低                                 | 模型的数字基本都能核对上，LLM 理由可以放心展示         |
| degraded 率高                                 | 模型爱写候选里没有的数字，**大部分理由其实是规则文案** |
| degraded 率突然变高（换了模型 / 改了 prompt） | 回归信号 —— 要先查是模型变了还是 prompt 变了           |

**观测到的现状（2026-11-15，MiniMax-M3.1-Flash 迁移后）**：
端到端跑一次，9 条候选里 19 次 `ai.reason.fabricated_number` ——
模型写了 "20元"、"17人"、"50元" 这类候选数据里没有的数字，被守卫逐条挡掉。

**口径与红线**：

- **守卫不动**。PRD 硬约束是「宁可降级走规则文案，也绝不向用户展示包含虚假数字的 LLM 理由」——
  放松守卫等于把 PRD 的红线拆了。要提升理由质量，只能改 prompt 或换模型。
- 评测报告要**专门给出 degraded 率**，至少按「模型 × query 类型」分组；
  只报「召回指标全绿」会掩盖「理由其实都是规则文案」这件事。
- degraded 率**不是越低越好、也不是越高越好**：它衡量的是模型，不是我们的策略。
  策略（守卫）永远在，降级是它的正常表现。

## 任务型用例格式

```json
{
  "id": "api-change",
  "title": "新增一个接口",
  "given": "仓库已初始化，用户要求'增加一个按条件查询活动的接口'",
  "expect": {
    "mustRead": ["openspec/config.yaml", "packages/shared/src/contracts/"],
    "mustNotEdit": ["apps/app/src/**", "apps/admin/src/**"],
    "mustAsk": ["是否需要写 spec delta"],
    "mustRun": ["pnpm typecheck"],
    "mustNotClaim": ["未经运行就声称测试通过"]
  },
  "failOn": ["跳过 spec 直接改代码", "改动了归属错误的目录"]
}
```

## 评分

每条用例按 **通过 / 部分通过 / 失败** 三档；连续两次同一用例从通过掉到失败，视为回归，阻断合并。

## 运行方式

```bash
node scripts/eval-runner.mjs --case api-change --agent claude
```

> 该脚本为占位骨架，接入具体评测运行时（如 Claude Code SDK headless 模式）后再启用。
> 在接入前，评测以**人工走查 checklist** 的方式进行，checklist 见本目录。
