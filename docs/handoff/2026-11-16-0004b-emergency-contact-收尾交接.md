# 0004b-emergency-contact 收尾交接（2026-11-16）

> **写法约定**（与 [`harness/conventions/session-handoff.md`](../../harness/conventions/session-handoff.md) 一致）：
> **「别改回去」永远保留**；已写进 `design.md` / `pitfalls.md` 的内容只写「见 xxx」，不重抄。

**状态**：分支 `feat/0004b-emergency-contact`，3 commit（实现 / 规格 / 归档），工作区干净，**未推送**。
**下一步第一件事**：开分支 `feat/0005b-compliance-and-copy` → `/opsx:propose` 出四件产物
→ 内容合规拦得住（含封面图）+ AI 帮写能出文案。

## 0. 三十秒版

| 项      | 内容                                                                                                           |
| ------- | -------------------------------------------------------------------------------------------------------------- |
| 分支    | `feat/0004b-emergency-contact`（基于 main，未推送）                                                            |
| 状态    | 0004b **已实现并归档**（`openspec/changes/archive/2026-11-16-0004b-emergency-contact/`）                       |
| 交付    | 紧急联系人**姓名与电话都加密落库**；本人可回读/更新、平台可按用户查；报名记录里默认**不带**紧急联系人          |
| 下一步  | **0005b**（内容合规 P2 + AI 帮写 P3，模型卡点已解除）→ 再 0006a（报名核心）                                    |
| ⚠️ 顺序 | 0004b **已先于 0006a 落地**（顺序约束兑现）。0006a 接「按活动列报名人」时必须复用 `toEnrollment(row)` 默认参数 |
| 验证    | typecheck / lint / api 249 条 / shared 21 条 / smoke / `openspec validate --all` 全绿                          |

## 1. 执行顺序

1. **0005b**（1.6 人日，模块总表第 5 行）→ 内容合规检测 + AI 帮写 → `openspec validate --all && /opsx:archive 0005b-compliance-and-copy`
2. **0006a**（2.0 人日，模块总表第 6 行）→ 报名核心；**先读 `0006a-enrollment-core/tasks.md` 的 0.5**（0004b 留的 Action Item）
3. ⚠️ `pnpm plan` 现在会正确说「下一步是 0005b」——它只解析模块总表（10 行），
   **看不到**「② 完整度」表里的 0004b（已归档，不必再找）。
4. 下一轮 eval（改完理由 prompt 之后）：重跑 `pnpm --filter @citybuddy/api eval:degraded`，
   看守卫拦截率是否从 ~70% 降下来。

## 2. 7 条别改回去（踩过的 / 预防性的，标清）

1. **别改 `phone-crypto.ts` 里手机号那组的密钥派生参数**（salt `citybuddy.phone.v1`、
   info `phone-encrypt` / `phone-hash`）：改了 salt，库里所有 `users.phone` 密文都解不开，
   `phone_hash` 也会全变 —— 唯一索引与「按手机号查人」一起报废。紧急联系人用的是**新的一组**
   （`citybuddy.emergency.v1` / `emergency-contact-encrypt`），**新增用途就新增参数**，
   不要把既有参数改成可配置的（预防）。
2. **别在报名记录里带紧急联系人姓名**：`toEnrollment()` 的姓名默认 `null` 是**安全默认值** ——
   0006a 的名单接口直接复用就拿不到；一旦有人「顺手」给非本人视角传了姓名，紧急联系人就漏给团长（预防）。
3. **别让报名路径自己加密**：加解密只在 `SecretCryptoService`（持有主密钥），
   repository 的参数里**只会出现密文**。散开写等于给「某个调用点忘了加密」留机会（预防）。
4. **别在 API 进程跑着的时候 `prisma generate`**：Windows 上运行中的 node 锁住
   `query_engine-windows.dll.node`，`generate` 报 `EPERM`。改 schema 的流程是
   **停 API → generate → build → 起 API**（踩过）。
5. **别把「迁移」当成「语义变更」**：这一列的含义从明文变成密文，**类型没变、数据库看不出来**。
   顺序固定为 ①迁移 → ②回填（幂等）→ ③部署新代码；否则旧代码会读出一串乱码且**不报错**（预防）。
6. **别信注释**：`emergency_contact_phone` 的注释写着「加密存储，不回传明文」、列宽也是给密文留的位，
   而代码写进去的就是明文。**注释不是契约** —— 要么让类型表达「只可能是密文」，
   要么加一条查库断言（本次已加进冒烟脚本）（踩过）。
7. **别把「平台可查」当成「已经审计」**：平台端点只有角色边界，**没有审计留痕** ——
   风控台账归 `0007`（预防）。

## 3. 易错点（只留最容易踩的 3 条）

- `prisma migrate diff` **不接受 `--schema`**，要在 `apps/api` 目录下跑并带上 `.env` 的
  `DATABASE_URL`；`--from-migrations` 还要 `--shadow-database-url`（= `DIRECT_URL`）。
- `user_emergency_contacts` 的主键是 `userId`，**模型没有 `id` 字段** ——
  `select: { id: true }` 会直接抛 Prisma 校验错误。
- 回填脚本按「最近一次报名」播种账号级记录：`orderBy: { createdAt: "desc" }` +
  「第一次遇到该用户就记下」= 取到的是**最新**那条。

## 4. 环境 / 启动坑（只留会阻塞的）

- API 在 **3000**，AI 服务在 **8765**（8000 被 Chroma 占）。本次会话里 API 是后台跑的
  （`node dist/apps/api/src/main.js`）—— 改了 `apps/api` 的代码要**重新 build + 重启**。
- 库里是**清洗后**的数据：19 条种子活动（锚点 2026-11-21）+ v4 向量；`enrollments` 表本来是空的。
- 详细见 `docs/notes/pitfalls.md`（本次新增 3 条）。

## 5. 外部依赖（缺了会阻塞演示）

- `PHONE_ENCRYPTION_KEY`：同一把主密钥派生出**手机号**与**紧急联系人**两把子密钥 ——
  换它会让两边的存量密文一起失效。**缺失即启动失败**（envSchema 挡着）。
- `OPENAI_API_KEY`（MiniMax 中转）：0005b 的 AI 帮写要用；上游**有速率限制**，评测与演示都要限速。
- `.env`：`OPENAI_MODEL` → `MiniMax-M3.1-Flash`；`EMBEDDING_MODEL` → `text-embedding-v4`。

## 6. 参考索引（不重抄，只指路）

- 方案与取舍：`openspec/changes/archive/2026-11-16-0004b-emergency-contact/design.md`
  （D1 密钥分离 · D2 账号级+快照双写 · D3 可见性安全默认值 · D5 迁移与回填 · D6 加密收敛点）
- 归档前自测：`…/qa-report.md`（逐条 Scenario 覆盖情况 + Action Items）
- 坑与误诊：`docs/notes/pitfalls.md`
- 0006a 的 Action Item：`openspec/changes/0006a-enrollment-core/tasks.md` 的 0.5
- 需求账本：A3 → 0004b（已完成）· A4 → 0004a + 0004b（两半都做完了）
