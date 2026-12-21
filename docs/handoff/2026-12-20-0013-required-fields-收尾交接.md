# 0013-required-fields 收尾交接（2026-12-20）

> 写法约定见 [`_template.md`](_template.md) 与
> [`harness/conventions/session-handoff.md`](../../harness/conventions/session-handoff.md)。
> 已写进归档件 `design.md` / `pitfalls.md` 的内容只指路，不重抄。

**状态**：分支 `feat/0013-required-fields`，工作区干净，**未推送**。
**下一步第一件事**：`/opsx:archive 0013-required-fields` → 然后开 PR（**不自行合并**）。

## 0. 三十秒版

发局写侧把两项从可空改成**必填**：**活动区域**（城市 + 区）与**团长联系方式**。
C 端发局页与 B 端官方发局**同一套口径**（它们共用同一份契约与 DTO）。
**无数据库迁移**、**读模型一个字没改**、**不回填历史数据**。

⚠️ **两个「同段不同侧」的坑**（最容易踩）：
① PRD §4.1 的地理粒度约定里，「城市必选、区域可选」**只对检索侧成立** ——
发局写侧另立了一条例外（区域必填）。别把检索侧口径也改成必选。
② 契约里区是**名字**不是编码 ⇒ 只校验「非空」会「记下区名却没区编码」，
把 0012 修过的跨城命中坑从另一条路带回来 ⇒ **必须在所选城市内解析出区编码**，
解析不出就**拒绝发布**，不静默降级成「无区域的活动」。

## 1. 执行顺序

1. 共享契约（`packages/shared`）：`district` / `hostContactPhone` 改必填 → `pnpm --filter @citybuddy/shared test`
2. API DTO 收紧 + service 层区域合法性校验 → `pnpm --filter @citybuddy/api test`
3. `pnpm codegen`（**要数据库在跑**）→ 校验生成物里两项已非可选
4. C 端发局页 + B 端官方发布表单 → `pnpm --filter @citybuddy/app test` / `--filter @citybuddy/admin test`
5. e2e（C 端 c04 + B 端 b04）→ `pnpm exec playwright test -c tests/e2e/playwright.config.ts c04-create.spec.ts b04-official-publish.spec.ts`
6. 归档 → `openspec validate --all && /opsx:archive 0013-required-fields`

## 2. 6 条别改回去（踩过的 / 预防性的，标清）

1. **别把 `district` 的校验降级成「非空就行」**：区是**名字**，
   上海有「浦东滨江」「徐汇滨江」（地名）、杭州有行政区「滨江」⇒
   解析不出就没有区编码 ⇒ 结构过滤把这条活动滤掉。**必须**用
   `districtCodeOfInCity(name, cityCode)`（0012 的唯一解析入口）。**（预防）**
2. **别给 seed 的 27 条活动补手机号**：它们是「历史活动没有联系方式」的**活样本**，
   报名成功页那条「当前无法通过平台联系团长」的兼容路径靠它们守着。
   给它们编号码 = 伪造用户从没填过的联系方式。**（踩过：差点顺手补）**
3. **别把读模型的可空性也改了**：`ActivitySchema.district` / `districtCode` 仍可空，
   `host-contact` 端点对没有联系方式的活动仍返回 `{ phone: null }` ⇒
   历史活动照常可读、可报名。**（预防）**
4. **别把检索侧的区域口径也改成必填**：PRD §4.1 那一段里，
   「城市必选、区域可选」说的是**找局**；发局写侧是另一条。**（预防）**
5. **别用 MODIFIED 改场景标题**：OpenSpec 的 MODIFIED **不许丢场景**
   （报 `omits scenario(s) the current spec still has`）⇒
   删/改场景标题必须 REMOVED（带 Reason/Migration）+ ADDED（**换名**）。**（踩过）**
6. **别把 B 端当「另一个端」**：B 端官方发局共用 `AdminCreateActivitySchema` /
   `AdminCreateActivityDto` ⇒ 改基类**自动连带**收紧 ⇒ B 端表单的本地校验
   （含那个「不限区域」下拉）必须**同步**改，否则运营只能看到后端 422。**（踩过）**

## 3. 易错点

- **区域选完也不算数**：C 端选择器只让选到**区**（选城市本身会得到空区名）⇒
  提交前判的是**区名**（`districtName`）而不是区编码。
- **失焦才报错**：三个必填项都走「失焦/提交才开红字门」的口径 ⇒
  进页面就红字是上一轮踩过的坑（费用那次）。区域那格靠「打开选择器」开门。
- **dto-drift 原来只比字段名** ⇒ 查不出「契约收紧了、DTO 没收紧」。
  本轮补了**必填性对齐**断言（`isOptional()` vs Swagger `required`）。

## 4. 环境 / 启动坑（只留会阻塞的）

- **GitHub 直连不通**：这台机器上 `github.com` 超时，而系统代理在 WinINET 里
  （`127.0.0.1:7897`），git/curl 不用它 ⇒ 临时加：
  `git config --local http.proxy http://127.0.0.1:7897` +
  `git config --local http.schannelCheckRevoke false`（用完撤销）。
- **`pnpm codegen` 要数据库在跑**。
- **b04 e2e 的标题别放 13 位时间戳**：`e2e 官方局 ${Date.now()}` 长得像 QQ 号 ⇒
  语义合规层（LLM，真的在跑）会判成引流而拒掉（`MODERATION_REJECTED`）。
  已改成 6 位后缀。

## 5. 外部依赖（缺了会阻塞演示）

- **MiniMax 余额**：`OPENAI_API_KEY` 失效会返 402（余额不足）⇒
  **语义合规层会整体降级**（规则层仍生效）。本轮 b04 的失败就是它引起的。
- `.env`：`OPENAI_API_KEY` / `OPENAI_BASE_URL` / `OPENAI_MODEL`（本机是 MiniMax）。

## 6. 参考索引（不重抄，只指路）

- 方案与取舍：`design.md`（D1 收紧点 / D2 不加 `districtCode` / D3 两级校验 /
  D4 不回填 / D5 无迁移 / D6 错误定位 / D7 C 端形态 / D8 B 端同步）
- 坑与误诊：`docs/notes/pitfalls.md`（2026-12-20 两条）
- 任务清单：`tasks.md`（6 组 26 条，全部勾完）

## 7. 回滚方案（Owner 2026-12-20 要求写清）

**无 DB 迁移** ⇒ 回滚**只回退声明，不动数据**：

1. `packages/shared`：`district` / `hostContactPhone` 改回 `.nullable().default(null)`
2. `apps/api`：DTO 两项去掉 `@IsOptional()`、service 去掉两处校验
3. `pnpm codegen` 重新生成
4. C 端发局页 + B 端表单：去掉必填判定与必填标记（「不限区域」选项**可以**留着）

⚠️ **不删任何历史数据、不做任何数据修复** —— 读模型本来就是可空的，
回退后旧数据照常可读可报名。**回滚窗口内已经发出去的新活动**（带区域与手机号的）
也不用处理 —— 它们比回滚后的口径**更完整**，两边都能正常读。
