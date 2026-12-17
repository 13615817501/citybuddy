# AGENTS.md — 给所有 AI 代理的通用契约

> 本文件是**代理中立**的根契约。Claude Code 读 `CLAUDE.md`，其它代理（Cursor / Codex / Aider / OpenCode…）读本文件。
> 两者内容保持一致，`CLAUDE.md` 通过引用本文件避免双份维护。

## 0. 你是谁、在哪

- 你在一个 **pnpm monorepo** 中工作，四个应用共享 `packages/` 下的契约。
- 每次任务开始前，先看 [`docs/handoff/`](docs/handoff/README.md) 有没有交接单（有就读最新那份），再读 `openspec/config.yaml`（项目上下文与写作规则）、`docs/product/prd.md`（产品意图），再读本次变更对应的 `openspec/changes/<id>/`。
- **没有 spec 就没有代码**：若任务涉及行为变更且找不到对应 change，先用 `/opsx:propose` 补 spec（或明确告知用户为何可跳过）。
- **工作流命令由 OpenSpec CLI 提供**：`/opsx:propose` → `/opsx:apply` → `/opsx:archive`；`/ship` 与 `/scaffold` 是本项目自带的补充命令。

## 1. 目录地图（改动前先定位归属）

| 你要改的东西                       | 唯一归属位置                                         | 不要放在                                 |
| ---------------------------------- | ---------------------------------------------------- | ---------------------------------------- |
| 活动、报名、信用分、合规等业务规则 | `apps/api`                                           | `apps/admin`, `apps/app`                 |
| Prompt、意图识别、召回、模型调用   | `apps/ai-service`                                    | `apps/api`（除转发 HTTP 之外）           |
| C 端页面与交互                     | `apps/app`                                           | `apps/admin`                             |
| B 端运营页面                       | `apps/admin`                                         | `apps/app`                               |
| 接口契约 / DTO / Zod schema        | `packages/shared`                                    | 各自 app 里复制一份                      |
| 数据库 schema                      | `apps/api/prisma/schema.prisma`                      | 任何 SQL 脚本                            |
| 提示词                             | `apps/ai-service/app/prompts/` 或 `harness/prompts/` | 散落在业务代码里                         |
| 产品需求（PRD）                    | `docs/product/`                                      | `openspec/`（spec 是规范，不是叙事材料） |

**边界规则**

- `apps/api` 永远不直接依赖 `apps/ai-service` 的 Python 代码；两者通过 HTTP（`AI_SERVICE_URL`）或消息队列解耦。
- `apps/api` 可以依赖 `packages/shared`；`packages/shared` 不依赖任何 app。
- `apps/app` 与 `apps/admin` 不得互相引用，只共享 `packages/shared` / `packages/api-client` / `packages/ui`。

## 2. 强制工作流

```
理解需求 → (需要时) 写 spec delta → 拆 tasks → 实现 → 验证 → 归档前自测 → 归档
```

由 OpenSpec CLI 驱动：`/opsx:propose` → `/opsx:apply` → `/opsx:archive`。
**归档前必须自测** —— 跑什么、审什么、报告怎么写、有 P0 怎么办，
见 [`harness/conventions/pre-archive-qa.md`](harness/conventions/pre-archive-qa.md)。
细则见 [`openspec/config.yaml`](openspec/config.yaml) 的 context / rules。核心不变量：

1. **先读后写**：改任何文件前先 Read，禁止凭记忆编辑。
2. **契约先行**：跨端改动先改 `packages/shared` 的 Zod schema，再改实现；改动涉及契约时，先跑 `pnpm codegen` 再改前端调用方。
3. **小步提交**：一个 change 一个分支，提交信息遵循 [`harness/conventions/git.md`](harness/conventions/git.md)。
   ⚠️ **每个新 change 的第一个动作是 `git checkout -b feat/<change-id>-<短描述>`**，
   **绝不复用上一个模块的分支**（否则 diff 与提交历史会串到两个 change 里，squash 合并时分不清归属）。
   合并前自检：`git branch --show-current` + `git log --oneline main..HEAD`。
4. **改配置要同步改文档**：改动部署配置（compose / .env / Dockerfile / CI / schema / 接口）时，同一提交内更新描述它的文档，见 [`harness/conventions/config-docs-sync.md`](harness/conventions/config-docs-sync.md)。
5. **验证必须真实执行**：跑测试要贴真实输出，不得声称"应该能过"。
6. **Explore 优先**：改代码前先用 Explore 代理做一次广度搜索，再动手。
7. **不并行改同一文件**：并行子代理之间必须有文件边界不重叠。
8. **不吞错误**：catch 块必须处理或向上抛，禁止空 catch。

代码风格与命名另见 [`harness/conventions/code-style.md`](harness/conventions/code-style.md)
与 [`harness/conventions/naming.md`](harness/conventions/naming.md)。
**前端 UI 规范**另见 [`harness/conventions/frontend-ui-conventions.md`](harness/conventions/frontend-ui-conventions.md) ——
**① 静态资源**：图标必须**优先从设计稿提取**、其次生成干净 SVG，**严禁用 div + 伪元素拼图标**；
**② 交互反馈**：普通提示一律用**无遮罩、自动消失的轻量 Toast**，
**只有不可逆或影响他人的操作才配确认弹窗**（退出登录属常规操作，直接执行）；
**③ 路由级空态**（`not-found.tsx`）：必须给至少两个出口，且**每个出口都是真实可达的路由**，
**严禁编造内容或建议**（与「设计稿与契约冲突一律不显示」同根）。
**B 端表单校验规范**另见 [`harness/conventions/b-end-form-validation.md`](harness/conventions/b-end-form-validation.md) ——
**① 必填项**：Label 前置红色星号（`text-rose-500`），**严禁**在 Label 旁写「选填」；
**② 触发时机**：格式校验（手机号、金额）只在 **onBlur**；空值校验只在 **onSubmit** 全局扫描；
onChange **只清错不报错**（已报错的字段实时复判，合法即清红字）；
**③ 提交拦截**：有错就阻止请求，并把视口与焦点送到**第一个**报错字段。
可静态判的部分由 `scripts/check-b-end-form-validation.mjs` 机械守卫（挂在 admin 的 lint 里）。
全部约定见 [`harness/conventions/README.md`](harness/conventions/README.md) ——
**加新约定时必须在那里登记并在本文件引用，否则等于没写。**

### 会话开始时

先看 [`docs/handoff/`](docs/handoff/README.md) 有没有交接单 ——
有就读最新那份，从它的「三十秒版」开始；没有就按本文件的阅读顺序来。

### 什么时候该建议切会话

**代理观察到该切时，主动向用户提出并说明理由**，不要闷头继续做。
获同意后：写交接单 → 提交 → **给出下一会话的开场白**。
触发条件与交接单结构见 [`harness/conventions/session-handoff.md`](harness/conventions/session-handoff.md)。

## 3. 硬性约束

- 禁止 `any`（TS）与裸 `dict` 作为 API 边界类型（Python 用 Pydantic 模型）。
- 禁止在代码里硬编码密钥；一律走环境变量，模板见 `.env.example`。
- 禁止把 `packages/` 里的工具代码复制到 app 里——改一处生效一处。
- 数据库迁移只通过 Prisma：`pnpm --filter @citybuddy/api prisma:migrate`，**禁止**手写 `ALTER TABLE`。
- Prompt 改动必须留下 `apps/ai-service/app/prompts/` 内的版本化文件，不内联在 Python 字符串里。
- 新增依赖前先问：能否用现有依赖 / 标准库解决？

## 4. 验证清单（Definition of Done）

改动声称完成前，逐条确认：

- [ ] `pnpm typecheck` 通过（涉及 TS 时）
- [ ] `pnpm lint` 通过
- [ ] 相关单测通过，且**新逻辑有测试**
- [ ] 跨端契约改动已同步 `packages/shared` 并重新生成 `packages/api-client`
- [ ] 数据库变更已生成迁移文件
- [ ] spec delta 与实现一致（`tasks.md` 全部勾选）
- [ ] **归档前自测**已做：涉及接口变动则跑过 `pnpm --filter @citybuddy/api smoke`；
      纯内部逻辑则按 `spec.md` 静态审查过。报告格式与 P0 处理见
      [`harness/conventions/pre-archive-qa.md`](harness/conventions/pre-archive-qa.md)

## 5. 遇到不确定性时

- 能从代码里查到的，**先去查**，不要问。
- 查不到且影响正确性的，问用户；用「选项 + 推荐 + 理由」的形式提出。
- 查不到但属于合理默认的（比如命名风格），跟随现有代码，并说明你的选择。

## 6. 角色代理

需要专门视角时，加载 `harness/agents/` 下对应的角色卡（或 `.claude/agents/` 中的同名实现）：
`architect` / `backend-engineer` / `frontend-engineer` / `ai-engineer` / `qa-engineer`。
