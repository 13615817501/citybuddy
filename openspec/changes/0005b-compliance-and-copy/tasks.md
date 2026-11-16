# Tasks：内容合规与 AI 帮写（0005b-compliance-and-copy）

> 顺序：**契约 → 后端 → AI → 契约生成 → 集成验证 → 文档**。
> 本 change **不涉及数据库**（不落敏感词库，运营维护归 `0007`）→ 无 Prisma 迁移。
> 本 change **不涉及前端**（C 端发局页与帮写按钮归 `0008c`）—— 见文末说明。
> 每完成一条立即勾选。

## 1. 共享契约（packages/shared）

- [ ] 1.1 `packages/shared/src/contracts/activity.ts` 新增 `CopywritingRequestSchema` 与
      `CopywritingResponseSchema`：请求含 `title`（必填）/ `description` / `category`（复用
      `ActivityCategory`）/ `city` / `scheduledAt` / `capacity` / `feeMode` / `feeCents`；
      响应含 `title` / `description` / `tags` / `engine`（`"ai" | "fallback"`）/ `degraded`。
      **响应必须能表达「帮写失败且保留用户输入」** —— 所以请求体里要有 `description`，
      响应里要有 `engine` 与 `degraded`。
      验证：`pnpm --filter @citybuddy/shared typecheck` 通过；
      `CopywritingResponse` 类型里存在 `engine` 与 `degraded` 两个字段。
- [ ] 1.2 确认**复用**既有契约、不新造：`trust.ts` 的 `ModerationResultSchema`
      （`passed` / `hits` / `categories`）与 `ErrorCode.MODERATION_REJECTED` 直接复用，
      不新增错误码、不改 `trust.ts`。
      验证：`git diff --stat packages/shared/src/contracts/trust.ts` 为空；
      spec 里出现的错误码 `MODERATION_REJECTED` 在 `common.ts` 里能查到。

## 2. 后端 —— 规则层与判定编排（apps/api）

- [ ] 2.1 新增 `apps/api/src/modules/moderation/sensitive-words.ts`：
      内置静态词表（`{ word, category }[]`，`category` 沿用 `porn | gamble | drug | traffic | other`）
      与「联系方式形态」正则（微信号 / QQ / 手机号 / 私聊引流等）；
      导出 `matchSensitiveWords(text: string): { hits: string[]; categories: string[] }`。
      **误伤口径**：孤立出现「微信」**不拦**，只有「引流词 + 联系方式形态」
      （如「加微信：abc123」）或「联系方式形态本身」才拦。
      验证：单测断言「`微信：abc123` 命中 traffic」「`13800138000` 命中 traffic」
      「`我们活动结束后在群里通知集合` 不命中」「`周六一起打球` 不命中」。
- [ ] 2.2 新增 `apps/api/src/common/ai/ai-service.client.ts`：统一封装对 AI 服务的调用
      （baseUrl / `AI_SERVICE_API_KEY` / 超时 / 失败转译），供合规判定与帮写复用。
      **同时把 `discovery.service.ts` 里私有的 `callAi` 切到它上面** ——
      HTTP 调用 + 超时 + 错误转译抄三遍必然漂移（找局一份、判定一份、帮写一份）。
      验证：`pnpm --filter @citybuddy/api typecheck` 通过；
      `discovery.service.spec.ts` **不改一行断言**仍然全绿（行为不变的重构）。
- [ ] 2.3 新增 `apps/api/src/modules/moderation/moderation.service.ts`：
      编排两层判定 —— 先规则层（本地，永远可用），再语义层（调 AI 服务的 `/moderation/text`）；
      返回 `ModerationResult`（`passed` / `hits` / `categories`）+ `degraded` 标记。
      **降级口径**：语义层不可用时**以规则层结论为准**（命中仍拒，未命中放行）并置 `degraded`。
      验证：单测断言「规则命中 → `passed=false`」「语义层抛错 → 结论仍等于规则层且 `degraded=true`」
      「语义层判违规 → `passed=false`」。
- [ ] 2.4 `apps/api/src/modules/storage/storage.service.ts` 新增 `getObjectBytes(coverKey)`：
      用 `GetObjectCommand` 把封面图读回来（文件已在对象存储里，业务后端读回不违反
      「文件不经后端中转」—— 中转指的是**上传**路径）。
      验证：`storage.service.spec.ts` 新增用例（mock SDK）断言「返回读到的字节」
      「对象不存在时抛出可识别的错误」。
- [ ] 2.5 `moderation.service.ts` 增加封面图判定 `checkCoverImage(coverKey)`：
      读回字节 → **规则层**校验真实类型（magic bytes）与 key 扩展名是否一致 →
      调 AI 服务的 `/moderation/image` 做视觉判定（是否含二维码 / 微信号 / 引流话术 / 黄赌毒）。
      **降级**：文件读不到或语义层不可用 → 放行并置 `degraded`。
      验证：单测断言「真实类型与扩展名不符 → 判违规」「读不到文件 → 放行且 `degraded=true`」
      「视觉判定判违规 → 判违规」。
- [ ] 2.6 `activity.service.ts` 的 `create()` 接入检测：**文本检测与封面图检测都在
      `repository.create()` 之前**跑；命中即抛 422 + `code: "MODERATION_REJECTED"`，
      `details` 带上命中的词与分类。
      验证：单测断言「违规内容 → 抛 422 且 `repository.create` **未被调用**」
      （= 活动不被创建），以及「合规内容 → 正常创建」。
- [ ] 2.7 新增 `POST /activities/copywriting`（controller + service）：转发 AI 服务的
      `/discovery/copywriting`；AI 不可用 / 超时时**回显用户原本填写的标题与描述**，
      `engine = "fallback"`、`degraded = true`；生成结果**再过一遍规则层**，
      命中引流即视为帮写失败（同样回显用户输入）。
      验证：单测断言「AI 正常返回 → 透传标题 / 描述 / 标签」
      「AI 失败 → 响应里的标题与描述等于请求里的，且 `engine='fallback'`」
      「生成结果含微信号 → 不返回该文案，回显用户输入」。

## 3. AI 服务（apps/ai-service）

- [ ] 3.1 `app/core/llm.py`：`create_message()` 增加可选的 `content_blocks` 参数
      （OpenAI 兼容协议的 `content` 数组：`{type:"text"}` / `{type:"image_url", image_url:{url}}`）；
      **不传时行为完全不变**（`content` 仍是字符串）。
      验证：pytest 断言「传了内容块 → 请求体 `content` 是数组」
      「没传 → `content` 仍是字符串，且既有三个端点的测试不受影响」。
- [ ] 3.2 新增 `app/schemas/moderation.py`：`TextModerationRequest` / `TextModerationResponse`、
      `ImageModerationRequest` / `ImageModerationResponse` —— **Pydantic 模型，不许裸 dict**。
      图像请求携带 base64 图片与内容类型；响应携带 `verdict`（`pass` / `reject`）、
      `reasons`（命中的违规类型）、`available`（语义层是否可用）。
      验证：pytest 断言「缺字段 → 422」「非法 base64 → 422」。
- [ ] 3.3 新增两个版本化 prompt：`app/prompts/moderate-activity-text.md`（文本判定）与
      `app/prompts/moderate-cover-image.md`（封面图判定），文件头带 `version:` 与更新日期。
      验证：两个文件存在且头部含 `version:`；`prompt_version()` 能读出版本号。
- [ ] 3.4 新增 `app/services/moderation.py`：文本判定与图像判定两个方法，
      调 `LLMClient` 并解析结构化结果；**模型不可用 / 超时时返回 `available=false`**
      （让调用方知道「语义层缺席」，而不是把失败伪装成「通过」）。
      验证：pytest（假 LLM）断言「模型判违规 → `verdict='reject'`」
      「模型抛错 → `available=false` 且不抛异常」。
- [ ] 3.5 新增 `app/api/v1/moderation.py` 路由（`POST /moderation/text`、`POST /moderation/image`），
      在 `deps.py` 补服务依赖，并挂到 `api/v1/router.py`。
      验证：pytest 走 HTTP 断言「带正确 key → 200」「key 不对 → 401」。
- [ ] 3.6 修正 `app/services/copywriting.py` 的降级行为：模型不可用 / 超时时
      **回显请求里的 `title` 与 `description`**（不再编造「快来一起参加吧！」）；
      `app/schemas/activity.py` 的 `CopywritingRequest` 补上 `description` 字段。
      验证：pytest 断言「模型抛错 → 返回的 title / description 与输入一致、`engine='fallback'`」。

## 4. 契约生成与漂移防线

- [ ] 4.1 跑 `pnpm codegen` 生成 `packages/api-client`；
      验证：**连跑两次 diff 为空**（无漂移），生成的类型里有新的帮写请求 / 响应类型。
- [ ] 4.2 `apps/api/test/dto-drift.spec.ts` 纳入新增的帮写响应 DTO；
      验证：`pnpm --filter @citybuddy/api test` 通过，
      且**临时改一处 DTO 字段会让这个测试变红**（验证它真的会失败）。

## 5. 集成验证

- [ ] 5.1 `pnpm typecheck`、`pnpm lint`、`pnpm --filter @citybuddy/api test` 全绿；
      验证：贴出**真实输出**（不许写「应该能过」）。
- [ ] 5.2 `apps/ai-service` 的 `pytest` 全绿（`uv run pytest`），并跑 `ruff` / `mypy`；
      验证：贴出真实输出。
- [ ] 5.3 冒烟脚本 `apps/api/scripts/smoke-discovery.mjs` 补两条用例：
      ① 描述含微信号发局 → 断言 **422 + `MODERATION_REJECTED`**，且**活动没被创建**；
      ② `POST /activities/copywriting` → 断言返回标题 / 描述 / 标签；
      验证：`pnpm --filter @citybuddy/api smoke` 全绿，输出里能看到这两条新用例。
- [ ] 5.4 按 `harness/conventions/pre-archive-qa.md` 做**归档前自测**：
      逐条核对 spec 的每个 Scenario 有没有对应断言，把真实结果写进 `qa-report.md`；
      验证：报告里每个 Scenario 都有结论（通过 / 未覆盖 / 不适用），P0 当场修。

## 6. 文档

- [ ] 6.1 `docs/api/README.md`：接口清单加 `POST /api/v1/activities/copywriting`，
      错误码表加 `MODERATION_REJECTED`（422）；
      验证：文档里的每个码都能在 `packages/shared/src/contracts/common.ts` 找到。
- [ ] 6.2 `docs/plan/roadmap.md`：模块总表第 5 行（内容合规与 AI 帮写）标记完成情况；
      验证：文档里不再有「文本合规检测：待做」这类过期表述。
- [ ] 6.3 `docs/notes/pitfalls.md`：把本次踩到的坑**当场**记进去；
      验证：新条目在文件顶部的「已推翻」标记之后，且写清了现象与修法。
- [ ] 6.4 `docs/handoff/`：写本模块的收尾交接单（含「别改回去」清单），
      按 `harness/conventions/session-handoff.md` 的结构；
      验证：交接单里有「三十秒版」「执行顺序」「别改回去」三节。

## 本 change 不涉及的分组（说明，不是任务）

- **数据库**：不新增表、不加字段 → **无 Prisma 迁移**。
  敏感词库落库与运营维护归 `0007`（trust-safety 的 T2）；
  本次用内置静态词库（`apps/api/src/modules/moderation/sensitive-words.ts`），
  规则层接口按「一组词 + 一组正则」设计，`0007` 搬进表时**规则层不用改**。
- **前端（`apps/app` / `apps/admin`）**：C 端发局页、封面图上传交互、「AI 引擎帮写文案」按钮
  归 `0008c`；B 端敏感词配置归 `0007`。本 change 只提供接口与契约。
- **审核留痕与风控台账**：归 `0007`（沿用 `0004b` 交接单 §2 第 7 条：
  「平台可查」≠「已经审计」）。本次只落日志，不落库。

## Workflow follow-up

- 归档前跑 `openspec validate --all`，再用 `/opsx:archive 0005b-compliance-and-copy` 归档。
- 归档后更新 `docs/plan/roadmap.md` 的模块总表与周计划（W2）。
- 归档后写交接单，指向下一个模块 `0006a-enrollment-core`
  （先读它 tasks.md 的 0.5 —— 0004b 留的 Action Item）。
