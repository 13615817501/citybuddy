# 约定索引

> **约定不被引用 = 不存在。** 本目录的文件不会自动加载 ——
> 它们要靠 `AGENTS.md` 或某个角色卡显式引用才会生效。

## 索引

| 约定                                                       | 内容                                                                                                                                                                                  | 谁引用它                                                  |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| [`git.md`](git.md)                                         | 分支、提交信息、change 与分支的对应关系；**每个新 change 必须先 `checkout -b` 切独立分支，不许复用上一个模块的分支**                                                                  | `AGENTS.md` §2                                            |
| [`code-style.md`](code-style.md)                           | 工具管不了的部分：注释写什么、类型断言、错误处理层级、性能底线                                                                                                                        | `AGENTS.md` §2                                            |
| [`naming.md`](naming.md)                                   | 目录/文件/类型/表/字段的命名规则                                                                                                                                                      | `AGENTS.md` §2                                            |
| [`config-docs-sync.md`](config-docs-sync.md)               | 改部署配置时同步改描述它的文档                                                                                                                                                        | `AGENTS.md` §2                                            |
| [`pre-archive-qa.md`](pre-archive-qa.md)                   | 归档前的自测：跑什么、审什么、报告怎么写、P0 怎么办                                                                                                                                   | `AGENTS.md` §2、§4；`harness/agents/qa-engineer.md`       |
| [`session-handoff.md`](session-handoff.md)                 | 何时切会话、交接单写在哪、必含哪些节                                                                                                                                                  | `AGENTS.md` §0、§2；`harness/context/assembly.md`         |
| [`frontend-ui-conventions.md`](frontend-ui-conventions.md) | 前端 UI 规范：**静态资源**（图标优先从设计稿提取，禁止 CSS 拼图标）+ **交互反馈**（普通提示用无遮罩轻量 Toast，危险操作才确认）+ **路由级空态**（`not-found.tsx` 的出口必须真实可达） | `AGENTS.md` §2                                            |
| [`b-end-form-validation.md`](b-end-form-validation.md)     | B 端表单校验：必填星号、**onBlur 查格式 / onSubmit 查空值 / onChange 只清错**、提交拦截后聚焦第一个报错字段                                                                           | `AGENTS.md` §2；`scripts/check-b-end-form-validation.mjs` |

## 加新约定的流程

```
1. 先在 harness/conventions/ 写文件（本目录）
2. 在 AGENTS.md 里加引用 —— 指向具体文件，不是笼统说「见约定」
3. 如果只对某类任务生效 → 在 harness/agents/<role>.md 里引用
4. 提交
```

**第 2 步不能省。** 写完不引用 = 给自己写了一份永远不会被读到的文档，
比不写还糟 —— 它会让人误以为该规则已经生效。

## 与 skills 的区别

|          | 约定（conventions/）            | 技能（skills/）                                             |
| -------- | ------------------------------- | ----------------------------------------------------------- |
| 性质     | **约束** —— 始终适用            | **流程** —— 匹配任务类型时才加载                            |
| 加载方式 | 被 AGENTS.md 引用后随上下文读取 | 按 `description` 的触发词匹配                               |
| 落点     | `harness/conventions/`          | `.claude/skills/*/SKILL.md`（源在 `harness/prompts/task/`） |

判断标准：**「做这件事时必须怎么做」→ 约定；「做这件事的步骤是什么」→ 技能。**
