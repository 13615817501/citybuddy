# 0005b-compliance-and-copy 收尾交接（2026-11-16）

> **写法约定**（与 [`harness/conventions/session-handoff.md`](../../harness/conventions/session-handoff.md) 一致）：
> **「别改回去」永远保留**；已写进 `design.md` / `pitfalls.md` 的内容只写「见 xxx」，不重抄。

**状态**：**已合并进 `main` 并推送**（`main` @ `0d11bfe`）；本地 feature 分支已删，
远程 `origin/feat/0005b-compliance-and-copy` **保留作开发留痕**（不删）。
**下一步第一件事**：开分支 `feat/0006a-enrollment-core` → **先读** `openspec/changes/0006a-enrollment-core/tasks.md` 的 **0.5**（0004b 留的 Action Item）。

## 0. 三十秒版

| 项      | 内容                                                                                                        |
| ------- | ----------------------------------------------------------------------------------------------------------- |
| 分支    | 已并入 `main`（@ `0d11bfe`，已推送）；本地 feature 分支已删，远程分支留痕                                   |
| 状态    | 0005b **已实现并归档**（`openspec/changes/archive/2026-11-16-0005b-compliance-and-copy/`，含 qa-report.md） |
| 交付    | 发局前拦违规文案与**违规封面图**（视觉模型判二维码 / 微信号）；AI 帮写可用，失败时**回显用户输入**          |
| 下一步  | **0006a**（报名核心）→ 再 0006c；本模块的 Action Item 全部移交 **0007**（敏感词库、审核留痕、风控台账）     |
| ⚠️ 顺序 | 0005b 已先于 0006a 落地。**0006a 接「按活动列报名人」时仍要复用 `toEnrollment(row)` 默认参数**              |
| 🟢 服务 | **API（3000）与 AI 服务（8765）仍在后台跑着**，跑的是含本次改动的构建 —— 0006a 可直接接着用                 |
| 验证    | typecheck / lint 全绿 · api 281 条 · ai-service 64 条 · smoke 全绿（含真二维码封面图被拦）· 无 P0           |

## 1. 执行顺序

1. 开分支 `feat/0006a-enrollment-core` → 读 `openspec/changes/0006a-enrollment-core/tasks.md` 的 **0.5**
2. `/opsx:propose` 出 0006a 的四件产物 → 实现 → `openspec validate --all`
3. 归档 → `/opsx:archive 0006a-enrollment-core`
4. 归档后更新 `docs/plan/roadmap.md` 与 `docs/handoff/README.md` 索引，写下一份交接单

## 2. 6 条别改回去（踩过的 / 预防性的，标清）

1. **别把合规规则层搬到 AI 服务那一侧**：规则层（词库 + 联系方式形态）必须留在
   `apps/api`。它没有网络依赖、没有超时、不受模型抽风影响 ——
   搬过去就等于「AI 挂了合规检测整体消失」，发局链路跟着瘫。
   拦截口径归后端、判定能力归 AI 服务，这条分工见 `design.md` D1（预防）。
2. **别把「降级」写成「失败」**：AI 不可用时帮写必须**回显用户自己的标题与描述**，
   不是编一句「快来一起参加吧！」。请求体里**必须留着 `description` 字段** ——
   没有它，服务端**无从回显**（踩过：降级分支把「兜底文案」当成了「保留输入」）。
3. **别拿对象 key 的扩展名当图片类型**：扩展名是**客户端上报的** `contentType` 拼出来的，
   客户端可以撒谎 —— 把违规内容改名成 `.jpg` 直传，靠扩展名判断等于没判。
   真实类型要用文件头（magic bytes）判定（踩过）。
4. **别把发局的超时照抄别的链路**：上游延迟实测在 **6.7–30 秒**之间波动。
   预算不够时的降级是**静默劣化** —— 接口照样 200，只是帮写没生效。
   当前口径：发局请求级 20 秒（文本 8 / 视觉 12），帮写 30 秒（踩过：8 秒时帮写稳定走降级）。
5. **别把「接口返回 200」当成「功能可用」**：帮写要看 `engine` 字段
   （`ai` = 模型写的，`fallback` = 帮写失败、返回的是用户输入）。
   冒烟里只断言 2xx 会让降级蒙混过关（踩过）。
6. **别把「规则层放行」当成「内容干净」**：`available=false` 表示语义判定**没跑**，
   与「跑过了、判定通过」是两件事，必须能被分别表达（预防）。
   另一条同源的：**别把客户端提供的元数据当事实** —— 要有一条「从事实本身重核」的路径。

## 3. 易错点（只留最容易踩的 3 条）

- **AI 服务的请求字段是 snake_case**（`scheduled_at` / `fee_cents`），
  业务后端这边是 camelCase —— 转换发生在调用点，别改 AI 服务的模型（踩过：两端的 DTO 形状不一致）。
- **`LLMClient.create_message()` 的 `content_blocks`** 传了就会**整体取代** `user_content`
  —— 多模态调用时把文字放进内容块的 `text` 里，别指望两个参数叠加（预防）。
- **种子数据会被清空**：冒烟里「召回到活动」等三条检查变红，多半是库里没活动，
  不是召回坏了 —— 先跑 `pnpm db:seed` + 向量回填再排查（踩过）。

## 4. 环境 / 启动坑（只留会阻塞的）

- **API（3000）与 AI 服务（8765）已在后台运行**，跑的是含 0005b 改动的构建 ——
  0006a 可直接用，**不必重启**。要停就杀 `node dist/apps/api/src/main.js`
  与 `uv run uvicorn app.main:app --port 8765` 两个进程。
- **改了 `apps/api` 的代码要重新 build + 重启**：本次流程是
  **停 API → `pnpm --filter @citybuddy/api build` → 起 API**（Node 直接跑
  `node dist/apps/api/src/main.js`；AI 服务是 `uv run uvicorn app.main:app --port 8765`）。
- **AI 服务在 8765**（8000 被 Chroma 占）；API 在 3000；MinIO 在 9000。
- **库里是刚 seed 过的数据**：19 条种子活动 + v4 向量（本次开工时库是空的，
  补 `pnpm db:seed` + 向量回填才恢复 —— 详见 `qa-report.md` 的 Action Item 1）。
- **详情见 `docs/notes/pitfalls.md`**（本次新增 3 条：帮写降级编造文案、
  超时预算照抄导致静默劣化、扩展名不能当图片类型）。

## 5. 外部依赖（缺了会阻塞演示）

- `OPENAI_API_KEY`（MiniMax 中转）：合规判定与 AI 帮写都要调模型；
  **上游有速率限制**，一次演示里连着跑冒烟 + 评测容易把延迟推高（本次实测 6.7–30 秒）。
- `PHONE_ENCRYPTION_KEY`：同一把主密钥派生手机号与紧急联系人两把子密钥
  （沿用 0004b，见其交接单 §5）。
- `.env`：`OPENAI_MODEL` → `MiniMax-M3.1-Flash`；
  **该模型支持多模态**（`image_url` 内容块可用，已实测）—— 换模型时要重新验证这一点。

## 6. 参考索引（不重抄，只指路）

- 方案与取舍：`openspec/changes/0005b-compliance-and-copy/design.md`
  （D1 合规口径归 API · D2 分层判定与 fail-open · D3 封面图读回 + 视觉模型 ·
  D4 帮写降级回显 · D6 敏感词库不落库 · D7 错误码）
- 归档前自测：`…/qa-report.md`（逐条 Scenario 覆盖 + 5 条 Action Item，全部 P2/P3）
- 坑与误诊：`docs/notes/pitfalls.md`
- 0007 的 Action Item：敏感词库落库与运营维护、审核留痕、风控台账
- 需求账本：P2 / P3 → 0005b（已完成）
