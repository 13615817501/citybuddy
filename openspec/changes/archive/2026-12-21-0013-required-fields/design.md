# Design

## Context

本设计只回答「怎么把发局写模型的两项收紧落地」，动机与范围见 `proposal.md`，行为契约见 `specs/`。

当前状态（实测确认）：

- **跨端契约**（`packages/shared/src/contracts/activity.ts`）：
  `CreateActivitySchema` 里 `district: z.string().max(50).nullable().default(null)`、
  `hostContactPhone: PhoneSchema.nullable().default(null)`；
  `AdminCreateActivitySchema = CreateActivitySchema.extend({ hostId, status })` ⇒ **B 端契约是 C 端契约的派生**。
- **API DTO**（`apps/api/src/modules/activity/dto/activity.dto.ts`）：
  `CreateActivityDto.district` 带 `@IsOptional()`，`hostContactPhone` 带 `@IsOptional() + @Matches(/^1[3-9]\d{9}$/)`；
  `AdminCreateActivityDto extends CreateActivityDto` ⇒ **B 端 DTO 同样是派生的**。
- **区划字典**（`apps/api/src/common/geo/districts.ts`）是应用侧唯一事实源（上海 + 杭州）。
  写路径按「**城市 + 区名**」在**该城市内**反查区编码（`districtCodeOfInCity`，0012 引入）；
  契约里**只有区名 `district`，没有区编码字段**，区编码由 Repository 边界补齐。
- **读模型**（`ActivitySchema.district` / `districtCode`）可空；DB 三列（`district` / `district_code` / `host_contact_phone`）均可空。
- **错误定位机制已就位**：全局 `ValidationPipe`（`common/pipes/validation.pipe.ts`）把校验失败
  映射为 422 `VALIDATION_ERROR`，`details` 里带 `field`（= DTO 属性名）；
  前端 `publishFieldErrorText` 把 `field` 翻成中文字段名（**已认识 `hostContactPhone`，不认识 `district`**）。
- **seed 27 条活动一条都没有 `hostContactPhone`**；seed 直写 Prisma、绕过 DTO。

约束：

- 本期地理粒度只到行政区划，**不做定位与公里级距离**。
- 颜色/枚举烤进文件、跨端字段只在 `packages/shared` 定义、契约变更后必须 `pnpm codegen`。

## Goals / Non-Goals

**Goals:**

- 收紧**一处**（共享契约），让 C 端发局、B 端官方发局、API 校验**同一口径**。
- 新活动的活动区域**必然落在字典内、且属于所选城市**（不许出现「记了区名但区编码为空」的半截状态）。
- 历史活动**一行数据都不改**，读接口形状不变、无迁移、无回滚数据修复。
- 缺失/非法时给出**能定位到具体字段**的提示（前端能高亮对应输入位）。

**Non-Goals:**

- 不改读模型的可空性、不回填历史活动的区域与手机号。
- 不动检索侧的区域可选口径、不动评测集 query。
- 不新增契约字段（`districtCode` 不进契约）、不加数据库迁移、不改分类枚举。

## Decisions

### D1：收紧点放在**共享契约层**，不放在各自 DTO 层

**选 A（采纳）**：改 `packages/shared` 的 `CreateActivitySchema` 两项 ⇒ `AdminCreateActivitySchema` 自动继承 ⇒
再改 `CreateActivityDto` 两项 ⇒ `AdminCreateActivityDto` 自动继承。

**备选 B（否决）**：只在 API 的 DTO 上加必填校验，`packages/shared` 保持可空。
否决理由：契约是跨端唯一事实源，前端类型由它生成；契约说可空、接口说必填 ⇒
**契约与实现分叉**，前端会按「可空」写代码，测试也会按契约断言 —— 这类分叉正是 0006c 的老教训。

代价：B 端被**连带**收紧（约束③）。这是**要认的成本**，不是要绕开的问题 ——
B 端与 C 端本来就该同一口径，`activity-publishing` 的「官方活动 SHALL 与普通活动接受同一套必填校验」
已经写死了这条。绕开它才会产生第二套口径。

### D2：区域必填**只收紧区名**，不新增 `districtCode` 字段

**选 A（采纳）**：契约里 `district`（区名）由可空改必填（`z.string().min(1).max(50)`），
城市仍由区反查；前端仍从 `GET /geo/districts` 拿字典、只传区名。

**备选 B（否决）**：契约新增 `districtCode`，前端直接传编码。
否决理由：① 要改写模型形状与读接口（多一个字段要落库/透传/展示）；
② 前端得自己维护区编码字典 —— 违反「前端不复制字典，一律走 `GET /geo/districts`」；
③ 区编码的唯一解析入口 `districtCodeOfInCity` 是后端的事（0012 的教训：AI 路径与规则路径必须共用它）。

### D3：区域不只要「有」，还要「在字典内且属于所选城市」

**问题**：只做「非空」校验是不够的。契约里的区是**名字**，而上海有「浦东滨江」「徐汇滨江」这类**地名**、
杭州有行政区「滨江」。若只校验非空，`city=上海 + district=滨江` 会被送进
`districtCodeOfInCity("滨江", "310000")` ⇒ 返回 `null` ⇒ **记下区名、却没有任何区编码**
（0012 修的那个「跨城命中把本城活动全滤掉」的老坑，从另一条路回来）。

**决策**：区域校验**两级**：

1. **存在性**：区名非空、长度合法（DTO 层）。
2. **合法性**：区名在**所选城市内**能解析出区编码（service 层，字典是应用侧事实源，DTO 拿不到）。

不合法时**拒绝发布**并指明「活动区域不合法」，**不静默降级为无区域的活动**
（降级会让「必填」名存实亡）。

**备选（否决）**：解析失败就丢掉区约束、只按城市过滤（= 0012 检索侧的既有降级路径）。
否决理由：那条路径是为**检索**设计的（候选少、宁可放宽也别丢结果）；**写侧**相反 ——
写进去的是用户明确选的地段，放宽等于把用户的选择丢掉，还会制造「有区名无区编码」的脏数据。

### D4：历史数据**不回填**，读模型保持可空

**决策**：

- `ActivitySchema.district` / `districtCode` 仍可空；`hostContactPhone` 仍可空。
- seed 的 27 条活动**保持没有手机号** —— 它们正好是「历史活动缺联系方式」的**活样本**，
  补上手机号就毁掉了「报名成功页仍说明无法联系团长」这条兼容路径的验证前提。
- **不回填**任何历史活动的区域/手机号。

**备选（否决）**：回填。否决理由：给用户没填过的手机号编一个值 = **伪造隐私信息**；
而且回填就得改列的 NOT NULL，等于把「读模型保持兼容」这个前提自己拆掉。

**代价（认）**：新口径下可能出现「老活动没联系方式、新活动都有」的不一致。
这是**有意的**：老活动是过去的事实，页面仍按既有条件式口径说明「当前无法通过平台联系团长」
（`c-end-activity-detail` / `enrollment` 的 requirement 本来就是条件式的，行为不变 ⇒ **不需要 delta**）。

### D5：**不需要数据库迁移**

`Activity` 的 `district` / `district_code` / `host_contact_phone` 三列早已存在且可空；
本轮只收紧**应用层校验** ⇒ 无 DDL、无数据回填、**无回滚时的数据修复成本**。

**备选（否决）**：给三列加 NOT NULL 约束。
否决理由：历史 27 条活动没有手机号 ⇒ 迁移会直接失败；
要让它成功就必须先回填 = 回到 D4 否决掉的那条路。

回滚策略因此很简单：**回退契约与 DTO 的必填声明即可**，读模型本来就兼容，无需动数据。

### D6：错误提示复用既有的字段定位机制

- **后端**：全局 `ValidationPipe` 已把校验失败映射成 422 `VALIDATION_ERROR`，
  `details[].field` = DTO 属性名 ⇒ 缺 `district` 会报 `field: "district"`，
  缺 `hostContactPhone` 报 `field: "hostContactPhone"` ✅ 不用新造错误码。
- **前端**：`publishFieldErrorText` **已认识 `hostContactPhone`**，
  但**不认识 `district`** ⇒ 需要补一条映射（「活动区域」），否则高亮不到选择器。
- 字典合法性失败（D3 的第二级）不在 DTO 层 ⇒ 走 service 层抛业务异常，
  错误码沿用既有的 `VALIDATION_ERROR` 并带 `details.field = "district"`，
  这样前端的高亮逻辑**只有一条路径**。

### D7：C 端发局页的落地形态

- **选择器**：沿用现有 `DistrictPicker` + `DistrictSheet`（按城市分组的区胶囊）。
  改动只有一处语义：**未选区时不能提交**（`canSubmit` 纳入「已选区」），并给出缺哪一项的提示。
  「城市」不需要单独的必填项 —— 选了区，城市由区反查（`cityName` 已有该逻辑）。
- **团长联系方式**：在现有 `PHONE_PATTERN` / `hostContactPhoneValid` 之上，把「**未填**」也纳入必填判定；
  输入框加必填标记，红字落在输入框下方（不撑开布局）。
- ⚠️ **既有实现的复用**：这两处的校验骨架上一轮已经建好（`feeTouched` 那套「失焦才报错」的门），
  本轮只把「可空」改成「必填」并补上选择器那一侧，**不重写**。

### D8：B 端表单要**同步**收紧（否则运营只会看到后端 422）

`publish-form.tsx` 的必填校验是**前端本地**的（表单自己维护 `errors`）⇒
后端收紧后，若前端不跟着改，运营填完提交会拿到 422 而不是就地提示。
⇒ B 端表单要同步：区域选择器（区必选）+ 团长联系方式（必填 + `1[3-9]\d{9}` 格式校验），
缺失项提示与后端字段名对齐。

## Risks / Trade-offs

- **[读侧会出现「老活动没联系方式、新活动都有」的不一致]** → 有意为之（D4）。
  页面两条路径都已有规格（报名成功页的「无法联系团长」条件式表述），本轮**不改读侧**。
  ⇒ 风险控制靠**测试**：既有的「团长没填联系方式 → 说明无法联系，不编造一个号码」e2e 必须继续通过。
- **[契约变更是破坏性的]** → 契约与 DTO 一起改、`pnpm codegen` 一起跑；
  读模型形状不变 ⇒ **旧客户端不受影响**；写侧收紧 ⇒ 旧版本客户端若不填这两项会被拒（预期内，PRD 已同步）。
- **[B 端被连带收紧，可能超出运营预期]** → 这是「同一口径」的代价（D1）。
  proposal 与 design 都已写明，PRD 同步更新。
- **[区名重名导致「看起来有区、其实没区编码」]** → D3 的第二级校验把这类请求**拒绝**而不是静默落库；
  字典解析入口沿用 0012 的 `districtCodeOfInCity`（唯一入口，AI 路径与规则路径共用）。
- **[「请填写人均金额」式的初始报错]** → 上一轮已经在费用字段踩过这个坑（进页面就红字）。
  本轮两个必填项都遵循同一口径：**失焦或提交时才报**，初始态只显示占位与必填标记。
- **[seed 27 条活动没有手机号，可能被误当成 bug]** → 在 tasks 里明确写出「**不得补手机号**」及其原因。

## Migration Plan

**无数据库迁移**（D5）。上线顺序：

1. 契约（`packages/shared`）→ `pnpm codegen` → `packages/api-client` 生成物更新。
2. API DTO 两项收紧 + service 层区域合法性校验 + `district` 字段映射补齐。
3. C 端发局页（选择器必填 + 联系方式必填）、B 端发布表单同步。
4. 文档：PRD §4.1、API 文档的错误码/字段表（`docs/api/README.md`）。

**回滚**：回退第 1–3 步的代码即可。数据层没有任何变化 ⇒ **无需数据修复**；
历史上传的活动在新旧两种口径下都能正常读取与报名。

## Open Questions

无 —— 需要用户拍板的取舍（区域必选会改 PRD 的地理粒度约定、联系方式必填会删两条已批准场景）
已在 `specs/` 里以 REMOVED + ADDED 的形式显式记录，等本次评审确认。
