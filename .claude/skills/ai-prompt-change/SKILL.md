---
name: ai-prompt-change
description: 修改 Prompt、模型参数、检索或 AI 服务逻辑时的规范。当涉及 ai-service、prompt、模型、embedding、RAG、token、幻觉、评测时使用。触发词：prompt、提示词、模型、AI、embedding、检索、召回、幻觉、token。
---

# AI 行为变更

## 铁律

1. **Prompt 不内联在代码里** —— 一律放 `apps/ai-service/app/prompts/*.md`，用 loader 读。
2. **改 prompt 必须递增 version**，旧版本留档以便回滚与对比。
3. **改 AI 行为必须跑评测** —— 不允许只看一两个样例就下结论。
4. **结构化输出用 schema 约束**，不用正则抠 JSON。

## Prompt 文件格式

`apps/ai-service/app/prompts/<name>.md`：

```markdown
<!-- id: find-activity-v3 | version: 3 | updated: 2026-11-05 | owner: ai-team -->
<!-- 变更说明：收紧"已满"活动的判定，避免把 full 活动排在前面 -->

# 角色

你是 CityBuddy 的找局排序器。

# 输入

- 需求：{{query}}
- 候选活动：{{candidates}}

# 约束

1. 只从候选中挑选，不臆造活动。
2. 已开始 / 已取消 / 已下架的活动必须排除。
3. 每个候选给出 1–2 句理由。

# 输出

使用 match_result 工具返回，字段：

- activityId: string
- score: number (0-100)
- reason: string
```

Frontmatter 注释是**变更日志**，不是装饰。

## 版本管理

```bash
# 改的是新版本，不要覆盖旧文件
cp apps/ai-service/app/prompts/find-activity.md apps/ai-service/app/prompts/find-activity-v3.md
# version 递增，id 更新
```

## 评测要求

改动前后各跑一次，**对比**而非只看新的：

| 维度       | 怎么看                         |
| ---------- | ------------------------------ |
| 结构正确性 | 输出能通过 schema 校验（必测） |
| 事实正确   | 引用的活动/字段真实存在        |
| 分布       | 排序位置是否合理；别只看 top-1 |
| 成本       | token 用量（P50/P95）          |
| 延迟       | P50/P95                        |
| 稳定性     | 同一输入多次运行，输出是否一致 |

评测用例放 `apps/ai-service/tests/` 或 `harness/evals/`。**固定数据集 + 固定断言**（断言结构与范围，不断言具体措辞）。

## 模型调用规范

```python
# apps/ai-service/app/core/llm.py
response = client.messages.create(
    model=settings.ai_model,
    max_tokens=settings.ai_max_tokens,
    system=prompt_text,          # 从 prompts/ 加载，不硬编码
    messages=[...],
    timeout=settings.ai_timeout_seconds,
    tools=[match_result_tool],   # 用工具约束输出结构
)
```

| 关注点 | 要求                                                         |
| ------ | ------------------------------------------------------------ |
| 超时   | 显式设置，默认 60s                                           |
| 重试   | 429/5xx 指数退避，最多 2 次                                  |
| 缓存   | 缓存键包含 prompt version，否则改了 prompt 命中旧缓存        |
| 降级   | 模型不可用 → 规则召回 + 规则解释，**不要**直接 500           |
| 日志   | 记 token 与延迟；**不记**用户 PII 与完整 prompt 里的敏感字段 |

## 与 spec 的关系

AI 行为是**可观察行为**，必须有 spec：

- 输出结构变化 → `ADDED/MODIFIED` Requirement + Scenario
- 降级策略 → Scenario「AI 服务不可用时……」
- 成本/延迟目标 → 写进 Requirement 的可观察行为

## 常见错误

| 错误                        | 修法                      |
| --------------------------- | ------------------------- |
| prompt 写在 Python 字符串里 | 移到 `prompts/*.md`       |
| 改了 prompt 不升 version    | 递增并写变更说明          |
| 用正则从自然语言里抠 JSON   | 用 tool use / JSON schema |
| 只看 top-1 样例             | 看分布 + 固定数据集全量跑 |
| 缓存键不含 prompt version   | 加上                      |
| 模型失败直接 500            | 加降级路径                |
