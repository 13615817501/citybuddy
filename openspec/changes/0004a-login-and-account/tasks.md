# Tasks：登录与账号（0004a-login-and-account）

> **模块**：C 端账号链路 —— 微信授权登录 → 建号/回访 → 签发令牌；手机号加密落库
> **能力域**：`account-and-identity`（增量见 [`specs/account-and-identity/spec.md`](specs/account-and-identity/spec.md)）
> **依赖**：`0003-retrieval-pipeline`（已归档）
> **排期**：W2 前半
> **覆盖需求编号**：A1、A4（手机号部分）
> **实现方案**：[`design.md`](design.md)
>
> 勾选状态按**实际验证过**的来，没验证的一律留空。
> 每条任务都写明「怎么算完成」—— 验证写在任务描述里，不另开一个总的测试组。

## 0. 开工前必读（不算任务，是硬约束）

- **别用 tsx / esbuild 跑 Nest** —— DI 依赖 `emitDecoratorMetadata`，esbuild 不支持，
  报出来的错像守卫的锅。codegen 脚本已改成「先 `nest build` 再用 node 跑编译产物」，照抄这个做法。
- **别把加密后的手机号直接当唯一键** —— AES-GCM 每次密文不同，详见 design.md D1。
- **别在登录接口里不分「首次建号」与「回访」** —— 详见 design.md D4。
- **别让「用户不存在」和「凭证错误」返回同一个错误码** —— 凭证错误一律 401，详见 design.md D8。
- **别把 B 端登录拉进 0004a** —— B 端独立登录归 `0007` 的第一个 checkpoint。
- **别跳过响应体 DTO 直接返回领域对象** —— 那是 roadmap 缺口台账⑦ 的根因。

## 1. 共享契约（`packages/shared`）

> 契约先行：跨端字段只在这里定义，改完再改实现。

- [ ] 1.1 `UserSchema` 加 `cityCode` / `districtCode` 两个可空字段（行政区划编码，与 `city` 中文名并存）
      —— 验证：`pnpm --filter @citybuddy/shared typecheck` 通过；`User` 类型含这两个字段
- [ ] 1.2 新增微信登录的请求与响应 schema：请求含 `code` / `nickname?` / `avatarUrl?` / `phone?` /
      `preferenceTags?` / `homeCityCode?` / `homeDistrictCode?`；响应含令牌与用户资料
      —— 验证：shared 单测覆盖「偏好标签只接受约定集合内的值」「非法值被拒」
- [ ] 1.3 `ErrorCode` 加 `WECHAT_AUTH_FAILED` / `WECHAT_SERVICE_UNAVAILABLE` / `PHONE_IN_USE`
      —— 验证：`pnpm --filter @citybuddy/shared test` 通过，三个码可被引用
- [ ] 1.4 在 shared 里落一份 **C01 细分标签 → `PreferenceTag` 的映射表**
      （设计稿 13 个细分标签 → 8 个类目），供 `0008a` 前端直接引用，**别让前端各写一份**
      —— 验证：映射表覆盖 C01 设计稿里的全部 13 个标签，无遗漏（对照 `docs/design/screens/c-end/01-wechat-auth-preferences.html`）
- [ ] 1.5 shared 单测：新增/改动的 schema 与映射表各有覆盖
      —— 验证：`pnpm --filter @citybuddy/shared test` 全绿

## 2. 数据模型与迁移（`apps/api/prisma`）

> 涉及数据库结构变更，必须走 Prisma，禁止手写 `ALTER TABLE`（design.md D9）。

- [ ] 2.1 `schema.prisma` 改 `users`：加 `phone_hash`（`@unique`、`VarChar(64)`）、
      加 `home_city_code` / `home_district_code`（`VarChar(12)`）、
      `phone` 去掉 `@unique` 且列宽放宽到 `VarChar(200)`
      —— 验证：`pnpm --filter @citybuddy/api prisma:validate` 通过
- [ ] 2.2 生成 Prisma 迁移文件（分两步：先加列，再换唯一约束 —— 中间留给回填脚本）
      —— 验证：`pnpm --filter @citybuddy/api prisma:migrate` 成功，迁移文件已入库
- [ ] 2.3 写**回填脚本**（应用层脚本，不是 DDL）：把 `users.phone` 的明文加密写回并计算 `phone_hash`；
      脚本必须**幂等**（已是 `v1.` 开头的密文跳过）
      —— 验证：脚本连跑两次结果一致（第二次不改任何行）；回填后 `users.phone` 全部是 `v1.` 前缀
- [ ] 2.4 回填完成后加 `phone_hash` 唯一约束、去掉 `phone` 唯一约束
      —— 验证：`prisma migrate diff` 三处检查（status / schema 漂移 / 迁移历史漂移）**全部 empty**
- [ ] 2.5 迁移前备份 `users` 表（`pg_dump`），并把备份路径记进本 change 的归档说明
      —— 验证：备份文件存在且可读（`users` 行数与迁移前一致）

## 3. 后端 —— 密钥配置与加密工具（`apps/api/src/common/crypto`）

- [ ] 3.1 `app.config.ts` 的 `envSchema` 加 `PHONE_ENCRYPTION_KEY`（base64 编码 ≥ 32 字节）、
      `WECHAT_APP_ID` / `WECHAT_APP_SECRET` / `WECHAT_DEV_CODE` / `WECHAT_API_TIMEOUT_MS`；
      **密钥缺失即启动失败**
      —— 验证：删掉 `PHONE_ENCRYPTION_KEY` 启动 API → 启动即报错并指出缺失项（不是运行中才炸）
- [ ] 3.2 新增 `common/crypto/phone-crypto.ts`：
      HKDF-SHA256 派生 `enc` / `hash` 两个子密钥；AES-256-GCM 加密（随机 IV、密文带 `v1.` 前缀）；
      HMAC-SHA256 摘要；对应解密与「按摘要查」
      —— 验证：模块导出 `encryptPhone` / `decryptPhone` / `hashPhone` 三个纯函数，无 Nest 依赖
- [ ] 3.3 加密工具单测：加密往返一致、**两次加密密文不同但摘要相同**、非法密钥/非法输入报错不返回半成品
      —— 验证：`pnpm --filter @citybuddy/api test` 中 crypto 套件全绿（≥6 条）
- [ ] 3.4 `.env.example` 补这四个变量（`PHONE_ENCRYPTION_KEY` 写生成命令，不写真值）
      —— 验证：`.env.example` 里有占位说明，且**仓库里搜不到任何真实密钥**

## 4. 后端 —— 微信授权登录（`apps/api/src/modules/auth`）

- [ ] 4.1 `WechatAuthClient`：`code2session` HTTP 调用（超时走配置）、
      微信 errcode → 本项目错误码映射、**微信原始错误信息不回传前端**（只记服务端日志）
      —— 验证：单测覆盖「40029 → 401」「-1 / 超时 → 503」「上游错误信息不出现在响应体里」
- [ ] 4.2 开发期固定码放行：`NODE_ENV !== 'production'` 且 `code === WECHAT_DEV_CODE` 时映射到固定 openid；
      **`NODE_ENV === 'production'` 时完全忽略该变量**；`WECHAT_DEV_CODE` 为空 ⇒ 放行关闭
      —— 验证：**有一条专门的单测断言生产环境不放行**（交接单点名要测的分支）
- [ ] 4.3 `AuthService` 微信登录分支：`upsert` 建号 / 回访；
      `create` 写全（昵称、头像、密文手机号 + hash、偏好标签、常住区域编码 + 中文名），
      `update` 只写资料（昵称、头像、提交了才写手机号）——**不碰偏好与常住区域**
      —— 验证：单测覆盖「首次建号写入偏好与区域」「回访后偏好与区域不变」「回访提交手机号会更新」
- [ ] 4.4 封禁账号不签发令牌（`status = BANNED` → 403 `USER_BANNED`）
      —— 验证：单测断言封禁账号登录返回 403 且**没有令牌**
- [ ] 4.5 手机号归属冲突（`phone_hash` 唯一约束冲突）→ 捕获后转 422 `PHONE_IN_USE`，不吞异常
      —— 验证：单测断言返回 422 `PHONE_IN_USE`，且不出现未处理异常
- [ ] 4.6 请求与响应 DTO（`auth/dto/auth.dto.ts`）：请求校验 code/昵称/手机号格式/偏好标签枚举/区域编码；
      响应含令牌与用户资料；每个字段补 `@ApiProperty({ description: '中文说明' })`
      —— 验证：`http://localhost:3000/api/docs` 里 `/auth/login/wechat` 的每个字段都有中文说明
- [ ] 4.7 `POST /api/v1/auth/login/wechat` 端点（`@Public()`）+ `@ApiOperation` / `@ApiResponse`
      —— 验证：真实请求返回令牌与用户资料；`POST /api/v1/auth/login/sms` **行为不变**（回归）
- [ ] 4.8 非法偏好标签 / 非法区域编码 → 拒绝登录（422）并说明原因，**不创建账号**
      —— 验证：单测断言拒绝后 `users` 表没有新增行（这条对应规格的「非法取值拒绝登录」）

## 5. 后端 —— 偏好标签与常住区域落库，并接入检索

- [ ] 5.1 `common/constants/preference-tags.ts`：`import type { PreferenceTag }` + 本地 `as const satisfies`
      数组 + **编译期穷尽性断言**（shared 增了标签而这里没跟上 → 编译不过），见 design.md D5
      —— 验证：临时从 shared 删一个标签 → `pnpm --filter @citybuddy/api typecheck` 报错；改回后通过
- [ ] 5.2 建号时校验常住区域编码（`divisionByCode` 查字典）：查不到 → 422 拒绝登录
      —— 验证：单测覆盖「合法城市+区通过」「非法编码拒绝」
- [ ] 5.3 建号时把区域编码的**中文名**同步写进 `users.city`（展示用），编码写进 `home_city_code` / `home_district_code`
      —— 验证：建号后查库，两列都有值且中文名与字典一致
- [ ] 5.4 `discovery.service.ts` 接入用户常住城市：
      `intent.cityCode ?? user.homeCityCode ?? DEFAULT_CITY_CODE`（design.md D6）
      —— 验证：单测覆盖「用户有常住城市时按它收窄」「没有时回落默认城市」「用户本次说了别的城市时以用户说的为准」
- [ ] 5.5 `homeDistrictCode` 本期**不参与过滤**（不改 0003 已归档的检索行为）
      —— 验证：检索单测的既有断言全部仍然通过（回归）

## 6. 后端 —— 响应体 DTO 与 codegen（roadmap 缺口台账⑦）

- [ ] 6.1 给 C 端已上线的 200 响应补 DTO，**类名与现有 api-client 导出名对齐**：
      `ActivityDto` / `ActivityListDto` / `EnrollmentDto` / `ErrorDto` / `AuthTokensDto` /
      `WechatLoginResponseDto`；controller 用 `@ApiOkResponse({ type: XxxDto })` 声明
      —— 验证：Swagger 里 `/activities`、`/activities/{id}`、`/discovery`、`/enrollments/mine`、
      `/auth/login/*` 的 200 响应**都有 schema**（不是空对象）
- [ ] 6.2 `packages/api-client/codegen.mjs` 从「写死模板」改成**按 `components.schemas` 真生成**：
      处理 `$ref` / `enum` / `nullable` / `array` / `format: date-time` / `additionalProperties`；
      **遇到不认识的构造必须报错退出，不许静默跳过**（0003 的教训）
      —— 验证：生成的 `ActivityDto` 等类型与 design.md D7 的字段对齐清单**逐字段一致**
- [ ] 6.3 防漂移单测：断言 `toActivity()` / `toEnrollment()` 返回对象的 key 集合
      **等于** DTO 声明的属性集合（DTO 只是声明，返回值必须与之一致）
      —— 验证：故意改 DTO 一个字段名 → 该单测失败
- [ ] 6.4 跑 `pnpm codegen` 两次，`git diff --exit-code openapi.json packages/api-client/src/generated` 输出为空
      —— 验证：连续跑两次 codegen，第二次无任何文件变化

## 7. C 端（`apps/app`）

- [ ] 7.1 **本模块不改 C 端代码** —— C01 的授权页、偏好标签选择器、常住区选择器归 `0008a`。
      本模块只交付接口与契约；`0008a` 直接用第 1 组落下的映射表与 schema
      —— 验证：`git diff --name-only` 里没有 `apps/app/**`（避免顺手提前做前端）

## 8. 集成与真链路验证

> 跨边界验证。每个模块的固定收尾 —— 两次栽在「没有真打过 HTTP 边界」上，见 roadmap。

- [ ] 8.1 冒烟脚本加一条**微信登录链路**检查：真登录 → 拿到令牌 → 真打一个受保护端点 →
      断言令牌里的 roles 是 `["member"]`、建号后偏好与区域已落库
      —— 验证：`pnpm --filter @citybuddy/api smoke` 全绿
- [ ] 8.2 冒烟脚本加一条**未登录 401** 检查：不带令牌请求受保护端点 → 401 且响应体不含资源内容
      —— 验证：同上；且 401 的响应体**不含**任何活动字段
- [ ] 8.3 冒烟脚本加一条**回访登录不动偏好**检查：同一 code 登录两次 → 第二次后偏好标签与常住区域不变
      —— 验证：同上
- [ ] 8.4 全量回归：`pnpm typecheck` / `pnpm lint` / `pnpm --filter @citybuddy/api test` / `pnpm --filter @citybuddy/shared test`
      —— 验证：**贴真实输出**（不接受「应该能过」）
- [ ] 8.5 `openspec validate 0004a-login-and-account --type change` 与 `openspec validate --all` 通过
      —— 验证：两条命令均通过

## 9. 文档与收尾

- [ ] 9.1 `docs/api/README.md`：接口清单加 `POST /api/v1/auth/login/wechat`；
      错误码表加 `WECHAT_AUTH_FAILED` / `WECHAT_SERVICE_UNAVAILABLE` / `PHONE_IN_USE`
      —— 验证：表里三个新码的 HTTP 状态与实现一致
- [ ] 9.2 `docs/plan/roadmap.md`：模块总表第 3 行状态更新；**缺口台账⑦ 状态更新**；
      「顺序倒置⑦」标注已修（建号写偏好已落在本模块）
      —— 验证：表里 0004a 行显示已归档日期与达成情况
- [ ] 9.3 `docs/notes/pitfalls.md`：本模块踩到的坑**当场记**（尤其：加密列不能当唯一键这条，
      即使是预防性的也要记 —— 它极易踩）
      —— 验证：笔记里有「症状 → 根因 → 修法」三段，且注明是预防性还是已踩
- [ ] 9.4 交接单：写 `docs/handoff/` 开工交接单，含「三十秒版」「6 条别改回去」
      「易错点」「环境 / 启动坑」「外部依赖」「参考索引」六节
      —— 验证：下一个会话只读这一份就能开工

## 完成定义（Definition of Done）

- [ ] `pnpm typecheck` / `pnpm lint` 通过（贴真实输出）
- [ ] 相关单测通过，且**新逻辑有测试**：加密往返与唯一性、建号幂等、回访不动偏好、
      非法取值拒绝、生产环境不放行固定码、未登录 401
- [ ] 跨端契约改动已同步 `packages/shared` 并重新生成 `packages/api-client`（codegen 无漂移）
- [ ] 数据库变更已生成迁移文件，且 `prisma migrate diff` 三处检查全部 empty
- [ ] spec delta 与实现一致（本文件全部勾选）
- [ ] `openspec validate --all` 通过

## Workflow follow-up

- 归档：确认所有 task 已勾选 → `openspec validate --all && /opsx:archive 0004a-login-and-account`
- 归档后更新 `docs/plan/roadmap.md` 该行状态与 `pnpm plan` 的输出
- 演示前置：真实微信授权登录需要 `WECHAT_APP_ID` / `WECHAT_APP_SECRET`（见交接单「外部依赖」）
