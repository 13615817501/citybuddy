# 0004a-login-and-account 开工交接（2026-11-14）

**状态**：分支 `feat/0003-retrieval-pipeline`（0003 已归档，**下一模块要另开分支** `feat/0004a-login-and-account`），
工作区 干净，未推送。
**下一步第一件事**：开分支后跑 `/opsx:propose 0004a-login-and-account`，产出 proposal / specs / design.md / tasks.md 四件产物。

> **0003 已归档**：规格在 `openspec/specs/activity-discovery/spec.md`，
> 决策历史在 `openspec/changes/archive/2026-11-13-0003-retrieval-pipeline/`。
> 下一模块**不需要**再读 0003 的交接单（那三份已标作废，见 `docs/handoff/README.md`）。

## 1. 执行顺序

1. 开分支 + `/opsx:propose 0004a-login-and-account` → 四件产物齐（`openspec validate 0004a --type change` 通过）
2. 微信授权登录：`code2session` → 首次建号 / 回访更新 → 签发令牌 → `POST /auth/login/wechat`
3. 手机号加密落库（A4）→ 迁移 + `pnpm db:migrate`
4. 建号写入常住区域与偏好标签（C01 的「初始化活动偏好」）→ 建号时一次写全
5. 给 `Activity` 等响应体加 DTO（补 Swagger 缺口⑦）→ `pnpm codegen` 重跑无漂移
6. 单测（加密往返、唯一性、建号幂等、未登录 401）+ 冒烟脚本 → `pnpm --filter @citybuddy/api smoke`
7. 归档 → `openspec validate --all && /opsx:archive 0004a-login-and-account`

## 2. 6 条别改回去（踩过的 / 预防性的，标清）

1. **别用 tsx / esbuild 跑 Nest**（踩过）：DI 依赖 `emitDecoratorMetadata`，esbuild 不支持 → 报出来的错像守卫的锅。
   codegen 脚本已改成「先 `nest build` 再用 node 跑编译产物」，照抄这个做法。
2. **别把加密后的手机号直接当唯一键**（预防，未踩，但极易踩）：`users.phone` 现在是 `@unique`；
   AES-GCM 每次加密密文都不同 → 同一手机号两次登录会插两行，唯一性失效、查重失效。
   **解法**：加 `phone_hash`（HMAC-SHA256(手机号, 密钥)，**确定性**摘要）做唯一索引，`phone` 存密文；
   查用户一律用 hash 查。**密钥走环境变量，不进代码库。**
3. **别在登录接口里不分「首次建号」与「回访」**（预防，未踩）：首次要写偏好标签与常住区域，
   回访只更新资料 —— 混在一起会导致每次登录都把偏好清空。
4. **别让「用户不存在」和「凭证错误」返回同一个错误码**（预防，未踩）：会泄露「这个手机号已注册」。
   凭证错误一律 401，不区分「用户不存在」。
5. **别跳过响应体 DTO 直接返回领域对象**（预防，未踩）：那是 roadmap 缺口⑦ 的根因 ——
   Swagger 里所有 200 响应都是空的，`packages/api-client` 的 `ActivityDto` 只能写死模板。
   0004a 是归属模块，加 DTO 后必须重跑 `pnpm codegen` 并确认无漂移。
6. **别把 B 端登录拉进 0004a**（预防，未踩）：B 端独立登录（`0004c`）已并入 `0007` 的第一个 checkpoint，
   0004a 只做 C 端 —— 拉进来会撑爆 1.7 人日的模块上限。

## 3. 易错点（只留最容易踩的 4 条）

- **JWT 里的 roles 是签发时的快照**：改了角色要重新签发令牌，否则旧令牌一直带着旧角色。
- **微信 `code2session` 需要 AppID/Secret**：开发期可按短信码那样用固定 code 放行（`NODE_ENV !== production`），
  但**生产环境不能放行** —— 这条分支要显式测试。
- **C01 设计稿的偏好标签是 7 个**（飞盘/剧本杀/咖啡/骑行/徒步/羽毛球/桌游），
  而 `packages/shared` 的 `PreferenceTag` 有 8 个（含 `music`）—— **以 shared 为准**，
  两者不一致要在本 change 里对齐，别让前端各写一份。
- **建号时写入常住区域**：区域要存**行政区划编码**（`cityCode`/`districtCode`），
  中文名只用于展示 —— 与 0003 的结构过滤口径一致（见 0003 的 design.md D6）。

## 4. 环境 / 启动坑（只留会阻塞的）

- Docker Desktop 没起 → 数据库连不上（P1001）：先起它，再 `docker compose up -d`。
- **AI 服务端口是 8765**（8000 被 Chroma 占）→ 启动 API 时带 `AI_SERVICE_URL=http://localhost:8765`。
- 详细见 `docs/notes/pitfalls.md`（顶部有「已推翻」标记，先读再排查）。

## 5. 外部依赖（缺了会阻塞演示）

- **微信 AppID / Secret**：缺了也能开发（固定 code 放行），但**演示真实授权登录需要** → P1。
- `EMBEDDING_API_KEY`：✅ 可用（0004a 不依赖，但别把它改坏）。
- `ANTHROPIC_API_KEY`：❌ 当前这把被 Anthropic 直连拒绝（两种头都试过）。
  **不阻塞 0004a**（账号链路不调 LLM），AI 服务已改为「上游明确拒绝也降级」，不会 500。
- `.env`：`EMBEDDING_MODEL` **重复定义两次**（后者生效）—— 顺手删掉第一个，免得误导。

## 6. 参考索引（不重抄，只指路）

- **规格**：`openspec/specs/account-and-identity/spec.md`（A1 微信授权登录 / A4 手机号加密；A2 B 端登录归 0007，A3 紧急联系人归 0004b）
- **路线图**：`docs/plan/roadmap.md` —— 模块总表第 3 行（可归档最低条件）、缺口台账 ⑦（响应体 DTO 归属 0004a）、顺序倒置 ⑦（建号写偏好归 0004a）、技术债台账 ⑧–⑪
- **需求账本**：A1→0004a · A4→0004a + 0004b · A2→0007 · A3→0004b
- **设计稿**：`docs/design/screens/c-end/01-wechat-auth-preferences.html`（C01）
- **现有实现**：`apps/api/src/modules/auth/`（短信登录已通；`jwt.strategy.ts` + `RolesGuard` 已就位）
- **共享契约**：`packages/shared/src/contracts/user.ts`（`UserSchema` / `PreferenceTag`）
- **踩坑与误诊**：`docs/notes/pitfalls.md`、`docs/notes/bad-cases-0003.md`
