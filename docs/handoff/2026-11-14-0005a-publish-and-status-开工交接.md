# 0005a-publish-and-status 开工交接（2026-11-14）

**状态**：分支 `feat/0004a-login-and-account`，0004a 已实现并验证（**待归档**），工作区有未提交改动，未推送。
**下一步第一件事**：归档 0004a → `openspec validate --all && /opsx:archive 0004a-login-and-account`；
然后开分支 `feat/0005a-publish-and-status` 跑 `/opsx:propose 0005a-publish-and-status` 出四件产物。

> **0004a 已实现**：微信授权登录（建号/回访）、手机号加密落库（密文 + 摘要唯一索引）、
> 建号写入偏好与常住区域、用户常住城市接入检索、响应体 DTO 补齐（roadmap 缺口⑦ 已关）。
> 规格在 `openspec/specs/account-and-identity/spec.md`，决策在
> `openspec/changes/0004a-login-and-account/design.md`（**归档后目录会移到 `archive/`**）。

## 1. 执行顺序

1. 归档 0004a → `openspec validate --all && /opsx:archive 0004a-login-and-account`
2. 开分支 + `/opsx:propose 0005a-publish-and-status` → 四件产物齐（`openspec validate 0005a-publish-and-status --type change` 通过）
3. 发局必填校验（P1，三类非法输入：缺标题/开始时间已过/固定费用缺金额）—— 现有实现已覆盖后两类，**缺标题要补**
4. 状态随时间自动流转（P5）—— **规格写死「不依赖定时任务」**，见 §3 第 1 条
5. 仅发起人可取消（P4）—— 现有 `activity.service.ts` 的 `cancel()` **已经实现**，本模块主要是补测 + 边界
6. 封面图上传（roadmap 缺口③，接口归 0005a / 部署含 S3 归 0009a）→ 对象存储预签名 URL 直传
7. 单测 + 冒烟 → `pnpm --filter @citybuddy/api smoke`
8. 归档 → `openspec validate --all && /opsx:archive 0005a-publish-and-status`

## 2. 6 条别改回去（踩过的 / 预防性的，标清）

1. **别把加密后的手机号当唯一键**（未踩，但极易踩）：`users.phone` 现在存 AES-256-GCM 密文，
   **每次加密密文都不同** → 唯一性由新列 `users.phone_hash`（HMAC-SHA256 摘要）承担。
   查用户一律按 `phone_hash` 查。**改错的后果**：同一手机号插出多行、查重静默失效。
   0004a 已改过一处：短信登录的 `upsert({ where: { phone } })` 改成 `where: { phoneHash }`。
2. **别在 `apps/api` 运行时 import `@citybuddy/shared` 的值**（踩过，0003）：
   shared 只发源码，API 是 CommonJS 且 Nest 依赖 `emitDecoratorMetadata` → 运行时 `require()` 一个 `.ts` 会炸。
   要用枚举值就 `import type` + 本地 `as const satisfies` 数组 + `Exclude` 编译期穷尽性断言
   （样板见 `apps/api/src/common/constants/preference-tags.ts`）。
3. **别用 tsx / esbuild 跑 Nest**（踩过）：DI 依赖 `emitDecoratorMetadata`，esbuild 不支持 →
   报出来的错像守卫的锅。codegen 脚本已改成「先 `nest build` 再用 node 跑编译产物」，照抄这个做法。
4. **别手改 `packages/api-client/src/generated/types.ts`**（预防）：它现在是**真生成器**的产物 ——
   `codegen.mjs` 按 `components.schemas` 遍历生成，遇到不认识的构造**直接报错退出**。
   原来的版本是「写死模板 + 只取 3 个枚举」，是个假生成器（0004a 已修，见 `docs/notes/pitfalls.md`）。
5. **别在加响应体 DTO 时手写字段清单**（预防）：DTO 声明的字段集合必须等于实际返回对象的字段集合，
   有单测守着（`apps/api/test/dto-drift.spec.ts`）。改 DTO 后跑 `pnpm codegen`，根脚本已含 `prettier --write`
   —— 不然 pre-commit 钩子会把生成物改一遍，下次再生成就「有漂移」了。
6. **别把 B 端运营台与 B 端登录拉进 0005a**（预防）：B 端独立登录归 `0007` 的第一个 checkpoint（原 `0004c`）。
   拉进来会撑爆模块人日上限（上限 2.5 天，0005a 估 2.0）。

## 3. 易错点（只留最容易踩的 4 条）

- **状态流转不要做成定时任务**：主规格 P5 的 Scenario 明确写「状态判定不依赖定时任务」——
  系统停机期间活动也该正确显示为进行中/已结束。**惰性判定**（读取时按时间算）是唯一合规的做法。
- **状态判定与「已取消/已下架」要分清**：P5 里「进行中」「已结束」是**按时间算出来的**，
  「已取消」「已下架」是**库里存着的状态**。前者不能落库成列（否则就得靠定时任务刷新），
  后者落库。取值口径见 `openspec/specs/activity-publishing/spec.md` 的 P5。
- **封面图直传走预签名 URL**：客户端先向 API 要一个预签名 URL，直传对象存储，再把对象 key 回传给发局接口 ——
  **不要让文件流经业务后端**。本地 S3 是 MinIO（`cb-minio` 容器，见 `.env` 的 `S3_*`）。
- **错误码按 `error.code` 分支**：参数校验失败是 **422 / `VALIDATION_ERROR`**（0004a 已把 Nest 默认的
  400 / `BAD_REQUEST` 改过来，因为 `docs/api/README.md` 的错误码表一直写的是 422）。

## 4. 环境 / 启动坑（只留会阻塞的）

- **API 启动前必须有 `PHONE_ENCRYPTION_KEY`**：0004a 起它是**必填**，缺失即启动失败
  （生成：`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`）。
- **AI 服务端口是 8765**（8000 被 Chroma 占）→ 启动 API 时带 `AI_SERVICE_URL=http://localhost:8765`。
- Docker Desktop 没起 → 数据库连不上（P1001）：先起它，再 `docker compose up -d`。
- 详细见 `docs/notes/pitfalls.md`（顶部有「已推翻」标记，先读再排查）。

## 5. 外部依赖（缺了会阻塞演示）

- **微信 AppID / Secret**：缺了也能开发（开发期固定码放行，`WECHAT_DEV_CODE` 前缀），
  但**演示真实授权登录需要** → P1。
- `EMBEDDING_API_KEY`：✅ 可用（0005a 不依赖，但别把它改坏）。
- `ANTHROPIC_API_KEY`：❌ 当前这把被 Anthropic 直连拒绝。**不阻塞 0005a**（P3 AI 帮写归 `0005b`）。
- `.env`：`EMBEDDING_MODEL` **重复定义两次**（后者生效）—— 顺手删掉第一个，免得误导。

## 6. 参考索引（不重抄，只指路）

- **规格**：`openspec/specs/activity-publishing/spec.md`（P1 校验必填 · P4 仅发起人取消 · P5 状态自动流转）
- **路线图**：`docs/plan/roadmap.md` —— 模块总表第 4 行（0005a 的可归档最低条件）、
  缺口台账③（封面图上传，接口归 0005a）、技术债台账⑧–⑪
- **设计稿**：`docs/design/screens/c-end/04-create-activity.html`（C01 之外的发局页）
- **现有实现**：`apps/api/src/modules/activity/`（`create()` 已有部分校验、`cancel()` 已实现 P4）
- **共享契约**：`packages/shared/src/contracts/activity.ts`（`ActivitySchema` / `CreateActivitySchema`）
- **踩坑与误诊**：`docs/notes/pitfalls.md`（0004a 新增了 4 条：手机号唯一性、upsert 键失效、假生成器、422 口径）
