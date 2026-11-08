# harness/ — AI 代理运行时层

> Harness（挽具）= 把模型"套进"工程约束里的那层装置：给它身份、给它工具、给它上下文、给它反馈回路。
> 本目录是**与工具无关的源**（source of truth）；`.claude/` 是它在 Claude Code 上的实现，`.cursor/`、`.codex/` 等同理。

## 组成

| 目录           | 作用                                            | 对应 Claude Code                                    |
| -------------- | ----------------------------------------------- | --------------------------------------------------- |
| `agents/`      | 角色卡：职责、边界、产出物、禁止事项            | `.claude/agents/*.md`（子代理）                     |
| `prompts/`     | 稳定提示词：系统级（角色/风格）+ 任务级（流程） | 技能正文 / 命令模板                                 |
| `context/`     | 上下文装配：每个任务要加载什么、按什么顺序      | CLAUDE.md 的阅读顺序                                |
| `sandbox/`     | 工具权限策略与路径边界                          | `.claude/settings.json` 的 `permissions`            |
| `mcp/`         | MCP 服务器注册表                                | `.mcp.json`                                         |
| `evals/`       | 代理行为评测集与评分标准                        | 无直接对应，CI 可跑                                 |
| `conventions/` | 团队约定：Git、命名、代码风格、会话交接         | 见 [`conventions/README.md`](conventions/README.md) |

## 核心设计原则

**1. 渐进式披露（Progressive Disclosure）**
一个代理不需要一次性读完整个仓库。上下文按"任务需要 → 最小必要集"装配：

```
任务描述
  → context/assembly.md 决定加载什么
    → docs/handoff/（有交接单时优先读）
    → AGENTS.md（硬约束，永远加载）
    → openspec/config.yaml（项目上下文与规则，永远加载）
    → openspec/changes/<id>/（本次变更相关）
    → packages/shared/src/contracts/（仅当跨端）
    → 具体源文件（仅当相关）
```

**2. 角色分离，而不是角色扮演**
`agents/` 下的角色卡**不是**让一个代理"扮演"专家，而是给子代理**划定上下文边界**：
它只看该领域相关的文件、只输出该领域的产出物，从而避免串味和上下文污染。

**3. 单一事实源**
提示词、权限、MCP 配置只在这里定义一次，各 IDE 适配层通过引用/复制保持同步。修改时**先改这里**。

**4. 约定必须被引用**
`harness/` 下的文件**不会自动加载**。`conventions/` 里的约定要靠 `AGENTS.md`
或某个角色卡显式引用才生效 —— **写完不引用 = 给自己写了一份永远不会被读到的文档**，
比不写还糟。加新约定的流程见 [`conventions/README.md`](conventions/README.md)。

**5. 反馈闭环**
`evals/` 定义"什么叫做得对"。每次改动代理行为的 prompt / skill 后，跑一次评测，避免 prompt 劣化。

## 适配到新 IDE

新增一个 IDE 适配层时，只需要三步：

1. 在 `agents/` 找到源角色卡；
2. 按目标工具的 frontmatter 格式做**格式转换**（不改内容语义）；
3. 在目标工具的配置文件里注册。

不要在适配层里新增约束——那是 `harness/` 的职责。
