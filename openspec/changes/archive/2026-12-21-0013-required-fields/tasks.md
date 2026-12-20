# Tasks

> **执行顺序**：契约 → 后端 → C 端 → B 端 → 集成验证 → 文档。
> 每完成一条立即勾选（`- [ ]` → `- [x]`）。
> ⚠️ **不涉及 AI 服务**（意图提取与检索侧的区域可选口径**不变**，见 design.md D2 / Out of Scope）。
> ⚠️ **不涉及数据库迁移**（design.md D5：三列早已存在且可空，本轮只收紧应用层校验）。

## 1. 跨端契约（packages/shared）

- [x] 1.1 `CreateActivitySchema.district` 由可空改**必填**（`z.string().min(1).max(50)`，去掉 `.nullable().default(null)`）；
      验证：shared 单测断言「缺 district 解析抛错」「有 district 解析出短名」两条都成立
- [x] 1.2 `CreateActivitySchema.hostContactPhone` 由可空改**必填**（`PhoneSchema`，去掉 `.nullable().default(null)`）；
      验证：shared 单测断言「缺 hostContactPhone 解析抛错」「合法手机号解析成功」
- [x] 1.3 确认 `AdminCreateActivitySchema`（= `CreateActivitySchema.extend`）**自动继承**这两项必填，
      并改写 `packages/shared/test/official-activity.spec.ts` 里「hostContactPhone 仍可省略」那条用例
      （**换名**为「hostContactPhone 必填且必须是合法手机号」，断言同步改）；
      验证：`pnpm --filter @citybuddy/shared test` 全绿，且该文件里不再有「仍可省略」字样
- [x] 1.4 跑 `pnpm codegen` 更新 `openapi.json` 与 `packages/api-client/src/generated/**`
      （**禁止手改生成物**；需数据库在跑）；验证：生成物里 `district` / `hostContactPhone` 已非可选，
      且 `git diff --stat` 只含契约相关的两处字段变化

## 2. 后端（apps/api）

- [x] 2.1 `CreateActivityDto.district` 去掉 `@IsOptional()` 并加 `@MinLength(1)`；
      `hostContactPhone` 去掉 `@IsOptional()`（保留 `@Matches(/^1[3-9]\d{9}$/)`）；
      验证：API 单测「缺 district → 422 且 `details[].field === "district"`」「缺 hostContactPhone → 同理」
- [x] 2.2 service 层加**区域合法性**校验：`district` 必须在**所选城市内**能解析出区编码
      （用 `districtCodeOfInCity`，design.md D3），解析不出 ⇒ 拒绝发布并带 `details.field = "district"`；
      ⚠️ **不静默降级成「无区域的活动」**
- [x] 2.3 验证 `AdminCreateActivityDto extends CreateActivityDto` 的继承链让 **B 端官方发局端点自动收紧**
      （缺这两项同样 422）；验证：API 单测覆盖官方发局端点的缺字段分支
- [x] 2.4 API 单测补齐四类用例：缺区域被拒 / 缺手机号被拒 / 区名不在字典内被拒 / 信息完整正常发布；
      验证：`pnpm --filter @citybuddy/api test` 全绿（当前基线 694 passed）
- [x] 2.5 **dto-drift 单测补「必填性对齐」断言**（评审要求）：
      现有 dto-drift 只断言**字段名**一致，**查不出「契约收紧了、DTO 没收紧」这种漂移** ——
      而这正是本轮最可能的漏改点。补一条：逐字段比较 shared schema 的必填性
      （Zod：`shape.x.isOptional()`）与 DTO 的必填性（Swagger 元数据里的 `required`），
      断言两者一致；验证：把 DTO 的 `district` 临时改回可选时该断言**会失败**（自证有效），
      改回后 `pnpm --filter @citybuddy/api test` 全绿

## 3. C 端（apps/app）

- [x] 3.1 `publishFieldErrorText` 补 `district` → 「活动区域」映射（**已认识 `hostContactPhone`，缺这一条**）；
      验证：单测断言 `publishFieldErrorText("district") === "活动区域"`
- [x] 3.2 发局页选择器：**未选区时不能提交**，且提交时明确说明缺的是「活动区域」
      （沿用既有 `canSubmit` + `badField` 高亮机制，不重写）；
      验证：e2e「未选区域不能发布」通过（见 5.1）
- [x] 3.3 发局页团长联系方式：由「选填」改**必填** —— 未填也拦、加必填标记、格式红字落在输入框下方不撑开布局；
      ⚠️ 沿用上一轮那套「失焦/提交才报」的门，**不要**改成进页面就红字
- [x] 3.4 C 端单测补齐（`publishFieldErrorText` 新映射 + 必填判定）；
      验证：`pnpm --filter @citybuddy/app test` 全绿

## 4. B 端（apps/admin）

- [x] 4.1 官方种子活动发布页：区/县选择器**去掉「不限区域」选项**（它就是「区域可选」的来源），
      改为区必选；城市选择保留（选城市时区列表随之收窄）
- [x] 4.2 官方发布表单：团长联系方式改**必填**（`1[3-9]\d{9}` 格式校验 + 缺失项提示），
      缺失项提示与后端字段名对齐（前端本地校验，**不等后端 422 才发现**）
- [x] 4.3 B 端 e2e（`b04-official-publish`）补选区（该文件现在只填了详细地址与手机号，**没填区**）；
      验证：b04 e2e 通过

## 5. 集成验证与测试

- [x] 5.1 `c04-create` e2e 补两条用例：「未选活动区域不能发布」「未填团长联系方式不能发布」；
      验证：两条都通过
- [x] 5.2 **历史兼容回归**：既有的「团长没填联系方式 → 说明无法联系，不编造一个号码」e2e 必须**继续通过**
      （它证明读模型仍兼容无手机号的历史活动）；验证：该用例通过
- [x] 5.3 seed **不动**既有 27 条活动（它们是「历史无手机号」的活样本，**不得回填**），
      并在 seed 里加一句注释写明「不得为这批历史活动补手机号」及其原因；
      ✅ **已核实（apply 前检查）**：seed 走 `prisma.activity.upsert` **直写库**，
      **不经过 `CreateActivitySchema` 也不经过 API 的 DTO** ⇒ 必填收紧**不会**让 seed 失败，
      无需任何豁免；seed 也**没有写** `hostContactPhone` ⇒ 该列落库为 NULL。
      策略：**直写库即豁免，不伪造手机号**；
      验证：`git diff` 里 seed 只有注释改动，无数据改动
- [x] 5.4 **历史活动「无手机号」的展示兼容回归**（评审要求）：
      ✅ **已核实（apply 前检查）**：C 端详情/报名成功页用 `v-if="hostContactPhone"` **隐藏**联系方式块，
      并给出「当前无法通过平台联系团长」的文案（`hostContactLoaded` 区分「还没取」与「取了但是没有」）；
      B 端审核与看板**从不展示**该字段 ⇒ **无需改代码**，只需回归证明不崩、不出现 `undefined`；
      验证：e2e「历史无手机号活动详情不崩」通过，且页面上不出现 `undefined`/`null` 字样
- [x] 5.5 **B 端同样补两条 e2e**（评审要求）：「未选区域不能发布」「未填手机号不能发布」
      （B 端表单本地校验，应在提交前就拦住，而不是等后端 422）；
      验证：两条都通过
- [x] 5.6 跑 `pnpm lint && pnpm typecheck` + 相关单测 + C 端/B 端发局相关 e2e
      （**不跑全量 E2E**）；验证：全部通过，贴出真实输出

## 6. 文档

- [x] 6.1 `docs/product/prd.md` §4.1：地理粒度约定由「城市必选、区域**可选**」改为「**城市与区域均必选**」，
      并写明团长联系方式为发局必填项；⚠️ 同节里「不做跨城匹配」等其余约定不动
      ⚠️ **只改「发局写侧」的口径**：检索侧仍是「城市必选、区域可选」，
      那条在 PRD §4.1 的地理粒度约定里与发局写侧**同段** ⇒ 改写时必须**只动发局相关的那一句**，
      **不得**连带把检索侧口径也改成必选；
      验证：改完后 §4.1 不再出现发局侧的「区域可选」，且检索侧的城市必选/区域可选口径原样保留
- [x] 6.2 `docs/api/README.md`：错误码与字段表补 `district` 与两项必填口径；
      验证：文档描述与实现一致（`district` 缺失 → 422 `VALIDATION_ERROR`）
- [x] 6.3 `docs/plan/roadmap.md` 记 0013 的位置与状态；`docs/notes/pitfalls.md` 记两条本轮踩到的坑：
      ① **OpenSpec 的 MODIFIED 不允许丢场景**（删场景必须 REMOVED + ADDED 换名，实测报
      `omits scenario(s) the current spec still has`）；
      ② **契约收紧会连带 B 端**（`AdminCreateActivitySchema` / `AdminCreateActivityDto` 都是派生）
      —— 验证：两条当场记入，不事后补写
- [x] 6.4 **回滚方案写进交接单**（评审要求）：**无 DB 迁移** ⇒ 回滚只需回退契约声明
      （`district` / `hostContactPhone` 改回可空）与两端前端的必填校验，
      **不删任何历史数据、不做数据修复**；读模型本来就是可空的，回退后旧数据照常可读；
      验证：交接单里写明「回滚 = 回退声明，无数据动作」

## Workflow follow-up

- 评审通过后归档本 change（`/opsx:archive`），把三份 spec 增量合入主 specs。
- **合并顺序**：先合本 PR；0013 的实现 PR 在本 change 归档后单独开。
- ⚠️ **不自行合并 PR**（项目规矩：CI 绿后先汇报，等 Owner 确认）。
- ⚠️ 合并后切回 `main` 并 `git pull --ff-only`，确认工作区干净、`openspec validate --all --strict` 仍 14/14。
