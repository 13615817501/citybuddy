# Tasks

> 分组顺序按 [`design.md`](design.md) 的依赖关系（字典 → 反查 → 意图 → 接口 → 前端 → 数据 → 测试 → 文档），
> 不是 config.yaml 的字面顺序 —— **字典与反查函数是后面每一组的前提**。
> **本轮无 Prisma schema 变更** ⇒ 无「生成迁移」任务
> （`activities.city_code` / `district_code` 两列 0003 已有，本轮只是往里写杭州的值）。
> 按 `config-docs-sync` 约定，**文档同步就地放在各组内**（同一提交完成）。
>
> ⚠️ **三条硬纪律贯穿全轮**：
> ① **上海的行为逐字节不变** —— 每组做完都要确认上海的 query 结果没变；
> ② **区名歧义必须按城市消解**（design D3）—— AI 与规则两条路径**必须走同一个函数**；
> ③ **seed 数据要干净**（design D5）—— 不得有 `e2e` / `冒烟` / 违禁词标记。

## 1. 区划字典与城市反查（design D1 / D4 / D5）

- [x] 1.1 `apps/api/src/common/geo/districts.ts`：字典改**表驱动**
      （`CITIES: { division, districts }[]`），加 `HANGZHOU`（`330100`）与 13 个区
      —— 上城 330102、拱墅 330105、西湖 330106、滨江 330108、萧山 330109、
      余杭 330110、临平 330113、钱塘 330114、富阳 330111、临安 330112、
      桐庐 330122、淳安 330127、建德 330182。
      **对外仍导出扁平数组 `ALL_DIVISIONS`（城市在前）** —— 形状不变。
      **验证**：`node -e "import('./apps/api/src/common/geo/districts.ts')"` 不可行（TS），
      改用 `pnpm --filter @citybuddy/api test` 里新增的字典断言（见 6.1）验证。

- [x] 1.2 加**按城市取子集**与**区编码 → 所属城市**的两个函数：
      `divisionsOfCity(cityCode)` 与 `cityCodeOfDistrict(districtCode)`。
      ⚠️ 后者是 D5「seed 按区反查城市」的依赖，**必须支持别名区**
      （上海的「临港」是浦东的别名 → 反查得 `310000`）。
      **验证**：单测断言「`310115`（浦东，含别名临港）→ 城市 `310000`」
      与「`330108`（滨江）→ 城市 `330100`」。

- [x] 1.3 加**按城市解析区名**的单一函数
      `districtCodeOfInCity(name, cityCode)`：
      只在该城市下的区（含别名）里找；找不到返回 `null`。
      ⚠️ **AI 路径与规则路径都调它**，任一路径都不许自己 `find` 一遍（design D3 的 Mitigation）。
      **验证**：单测断言「`districtCodeOfInCity("滨江", "310000")` → `null`」
      与「`districtCodeOfInCity("滨江", "330100")` → `330108`」。

- [x] 1.4 `DEFAULT_CITY_CODE` 的**默认值不变**（仍是 `310000`），
      但把「默认城市」改成**从字典取**（不再写死常量引用），
      并在 `.env.example` 与 runbook 里写明它**可由环境变量覆盖**。
      **验证**：`grep -n DEFAULT_CITY_CODE .env.example` 有说明；
      单测断言默认值仍为 `310000`（**现有部署行为不变**）。

## 2. 意图提取按城市收窄区名（design D3 —— 本轮核心）

- [x] 2.1 `apps/api/src/modules/discovery/retrieval/intent.ts`：
      `extractIntentByRules` 的区名匹配改为**在该用户的城市内**匹配
      （用 1.3 的 `districtCodeOfInCity`），未命中则**丢弃区约束、只按城市过滤**
      （**沿用既有的「区域取值非法」降级路径**）。
      ⚠️ `knownDistricts` 参数**保留**（白名单仍来自库，见 D4），只是解析时限定城市。
      **验证**：单测断言「上海用户输入含『滨江』→ `districtCode` 为 `undefined`
      （不是 `330108`）」。

- [x] 2.2 `apps/api/src/modules/discovery/ai-contract.ts`：
      `toIntent` 的 `districtCodeOf(ai.district)`（**全局查**）改为
      `districtCodeOfInCity(ai.district, cityCode)`。
      ⚠️ **AI 返回的区名若不属于该城市 → 丢弃区约束**，与规则路径**完全一致**。
      **验证**：单测断言「AI 返回『滨江』+ 城市 `310000` → 不设 `districtCode`」。

- [x] 2.3 `apps/api/src/modules/discovery/discovery.service.ts`：
      `knownDistricts()` 改为**按用户的城市取**该城市下**库里有活动的**区名
      （不再全局混在一起）。⚠️ 城市从 `userCtx?.homeCityCode ?? defaultCityCode` 取。
      **验证**：单测断言「上海用户的白名单里**不含**杭州的区名」。

- [x] 2.4 传给 AI 的 `known_districts` **白名单按城市给**
      （`extractIntent` 里调用处改用 2.3 的城市切片结果）。
      **验证**：单测断言「发给 AI 的 `known_districts` 不含其它城市的区名」。

- [x] 2.5 **回归断言**：上海用户输入「周末滨江羽毛球，50元以内，新手友好」
      ⇒ **不得**命中杭州滨江；区约束被丢弃后**仍按上海过滤**。
      ⚠️ 这条是**评测集 q01 的对应单测**（design D6）。
      **验证**：单测断言结果里的活动 `cityCode` 全为 `310000`。

## 3. `/geo/districts` 按城市返回（design D2）

- [x] 3.1 `apps/api/src/modules/geo/geo.controller.ts`：
      加**可选**查询参数 `cityCode`（城市编码，如 `330100`）。
      ⚠️ **不传时响应逐字节不变**（返回全部城市与其区域，扁平、城市在前）。
      **验证**：`GET /geo/districts` 的响应与改前**完全一致**（断言整体长度与前几项）；
      `GET /geo/districts?cityCode=330100` 只返回杭州及其 13 区。

- [x] 3.2 参数校验：指定了**未受支持的城市** ⇒ 返回**空数组**，**不报错**。
      **验证**：单测断言 `?cityCode=999999` → `[]`（且 HTTP 200）。

- [x] 3.3 契约同步：DTO 加可选查询参数；`pnpm codegen` 重跑
      （⚠️ **要数据库在跑** —— 见 `docs/notes/pitfalls.md` 2026-12-18 那条）。
      ⚠️ `packages/shared` 的 `AdministrativeDivisionSchema` **一个字段都不加**
      （它已是城市无关的扁平形状）。
      **验证**：`git diff openapi.json packages/api-client/src/generated` 只含新参数。

- [x] 3.4 更新 `docs/api/README.md` 的 `/geo/districts` 段（新增参数）。
      **验证**：文档里的参数名与代码**逐字一致**。

## 4. C 端：去掉写死的城市 + 广场城市筛选（design D8）

- [x] 4.1 `apps/app/src/pages/create/index.vue:130` 的城市兜底
      `?? "上海"` 改为「按选中区反查城市，查不到则用默认城市」——
      **不再写死字符串**。⚠️ 默认城市也要**从接口/契约来**，不许在前端硬编码。
      **验证**：选杭州的区时，城市显示为「杭州」（不是「上海」）。

- [x] 4.2 **登录页选区 / 发局页选地点**：确认这两处**完全走 `GET /geo/districts`**，
      前端不写死任何区名 ⇒ **字典一加即支持杭州**，**本组不改代码**。
      ⚠️ **必须实测确认**（不是看代码推断）：C 端能选到杭州的区。
      **验证**：e2e 断言登录页的区划列表里**含杭州及其区**。

- [x] 4.3 广场页加**城市筛选**（上海 / 杭州）：复用 `GET /activities?city=`
      （⚠️ 该参数**按中文名过滤**，传字典里的标准城市名）。
      **验证**：选中「杭州」⇒ 列表只含 `city === "杭州"` 的活动。

- [x] 4.4 广场的**默认筛选值 = 用户常住城市**；用户常住城市不在受支持列表里
      ⇒ **不预设筛选**（看全部）。⚠️ 受支持城市列表**从 `GET /geo/districts` 来**，
      **不许在前端硬编码城市名**。
      **验证**：杭州用户的广场默认只显示杭州活动；上海用户同理。

- [x] 4.5 广场的「城市」文案（`cityText`）当前是**从列表第一条里取的**
      ⇒ 加了城市筛选后它会变成筛选值的回显，需确认**不再显示错城的名字**。
      **验证**：切到杭州筛选后，标题区显示「杭州」。

## 5. Seed：杭州活动与城市反查（design D5）

- [x] 5.1 `apps/api/prisma/seed.ts`：活动的城市**改为按 `district` 反查**
      （不再逐条写死 `SHANGHAI.name` / `SHANGHAI.code`）。
      ⚠️ 用 1.2 的 `cityCodeOfDistrict`；**别名区也要对**（「临港」→ 浦东 → 上海）。
      **验证**：重跑 seed 后，上海的 19 条活动 `city`/`cityCode` **与改前逐字一致**。

- [x] 5.2 加 5 条杭州活动（design D5 的表）：滨江羽毛球 / 滨江夜跑 / 西湖咖啡探店 /
      余杭径山徒步 / 拱墅运河边桌游。⚠️ **`title` 不得含 `e2e` / `冒烟` / 违禁词标记**
      （2026-11-15 评测报告 §1.1 的坑：6 条冒烟活动占了 top10 的位置，把基线测歪了）。
      ⚠️ `daysFromSaturday` 沿用**同一套「最近的周六」锚点**，保证时间分布与上海一致。
      **验证**：`grep -n "e2e\|冒烟" apps/api/prisma/seed.ts` **零命中**；
      重跑 seed 后库里 24 条活动、其中 5 条 `cityCode === "330100"`。

- [x] 5.3 演示用户（`seed_operator` / `seed_host` / `seed_member`）的城市
      **仍是上海**（不改）—— ⚠️ 改了他们会让 B 端演示与 e2e 的既有断言全变。
      **验证**：seed 后这三个用户的 `city` 仍为 `"上海"`。

## 6. 单测与 e2e（按组落地，不收尾再补）

- [x] 6.1 **字典与反查**（对应组 1）：新增单测断言
      「字典含 2 个城市」「上海 16 区 / 杭州 13 区」「按城市取子集」
      「区编码 → 所属城市（含别名）」「按城市解析区名（跨城返回 null）」。
      **验证**：`pnpm --filter @citybuddy/api test` 全绿。

- [x] 6.2 **意图提取**（对应组 2）：见 2.1–2.5 的五条断言。
      ⚠️ **q01 对应的那条是回归断言**，不是新增功能。
      **验证**：`pnpm --filter @citybuddy/api test` 全绿。

- [x] 6.3 **geo 接口**（对应组 3）：`preferences.spec.ts` 里
      「`list` 长度 17」「上海 16 区」的断言改为**按城市分组断言**
      （「上海 17 项」「杭州 14 项」），并加「按城市查询」与「未支持城市返回空」。
      **验证**：单测全绿。

- [x] 6.4 **写死总数的断言改范围断言**：
      `admin-dashboard.spec.ts` 里 `plainCall === 1 ? 40 : 19` 是 **mock 返回值**
      （不是断言真实库），**不动**；但 `expect(result.publishedToday).toBe(19)`
      同样依赖 mock，**也随 mock 不动**。⚠️ **真正要改的是 e2e 里写死总数的断言**。
      **验证**：逐条确认改的每处都是「数据增长会变」的断言，mock 不动。

- [x] 6.5 **e2e**：现有 fixture 里 `cityCode: "310000"` 的**保留**
      （它测的是上海路径）；**另加杭州路径用例**：
      ① 登录页选区列表含杭州；② 发局页能选杭州的区且发布后城市为杭州；
      ③ 广场按杭州筛选只出杭州活动。
      ⚠️ e2e **本地要 `--workers=1`**（共用账号与数据库，并行跑会假失败）。
      **验证**：`pnpm test:e2e --workers=1` 全绿。

- [x] 6.6 **契约防漂移**：DTO 与 Zod 双写测试（`dto-drift.spec.ts`）自动覆盖新参数；
      **验证**：`pnpm --filter @citybuddy/api test` 全绿（无漂移报错）。

## 7. 评测集与文档同步

- [x] 7.1 `evals/queries.json` 加 3 条杭州 query（滨江夜跑 / 西湖看展 / 余杭徒步），
      `expectedActivityIds` 指向 5.2 的新活动 ID。
      ⚠️ **同时确认 q01 的期望值不变**（仍是上海的羽毛球局）——
      这是 D3 的回归靶子，**q01 变了 = 意图提取改坏了**。
      **验证**：`pnpm --filter @citybuddy/api eval:check` 通过（0 个无效 id）。

- [x] 7.2 跑**规则版基线** `pnpm --filter @citybuddy/api eval:baseline`，
      产出本轮结果文件。
      ⚠️ **跑之前先清库里的 e2e / 冒烟脏数据** ——
      2026-12-19 实测：不清库时 top10 里会出现「e2e 官方局」「官方冷启验证…」
      ⇒ **测的是脏数据**（这正是 2026-11-15 报告 §1 记的坑）。
      **验证**：结果文件里**没有** `e2e` / `冒烟` 开头的活动名；
      产出的文件与旧的 `2026-11-15-baseline-keyword.json` **可对比**。

- [x] 7.3 AI 口径（`eval -- --intent=llm --save` 与 `eval:degraded`）：
      ⚠️ **本机模型密钥实测 401**（2026-12-19）⇒ 拿不到就**如实标注未重跑**，
      **不拿旧数字冒充新数字**。
      **验证**：若跑不了，在产出里写明「本轮未重跑，引用 2026-11-15 存档」+ 原因。
      ⚠️ **实测结果（2026-12-19 晚）**：MiniMax 端点从 401 变成 **402**
      （`ai-service` 日志 141 次 402），**embedding 端点已恢复 200**。
      ⇒ **AI 口径（LLM 意图 / degraded 率）本轮未产出**，数字**引用 2026-11-15 存档**；
      **规则版意图口径 + 稠密通道可跑**（embedding 可用），已产出
      `evals/results/2026-12-19-retrieval.json`。
      ⚠️ **那次的 LLM 口径产物文件已删除** —— 28 条用例**全部**回落规则版
      （`intentSourceCounts = {"rules": 28}`），却顶着 `llm-intent` 的文件名，
      留着是给未来读者埋的雷。**不拿规则版冒充 LLM 版。**
      另：**杭州 5 条活动原先没有向量**（seed 不算 embedding），
      已用 `backfill-embeddings.mjs` 回填（5 条全成功），
      并实测 cos(存量, 现生成) = 0.9874 / cos(杭州, 现生成) = 0.9943
      —— 确认**稠密通道没被「换模型静默失效」**（技术债 ⑲ 的冒烟断言）。

- [x] 7.4 `docs/product/prd.md` 补「**当前支持的城市与区域**」一节
      （实测 PRD 里 0 处「上海」—— 是**该补而没补**，本轮补上）。
      **验证**：PRD 里能查到上海与杭州及其区划。

- [x] 7.5 `docs/plan/roadmap.md`：模块总表加 0012 一行；
      「跨模块的待办」表更新本轮处理的条目。
      **验证**：`node scripts/plan-status.mjs` 的输出与 roadmap 一致。

- [x] 7.6 `docs/notes/pitfalls.md` **当场**记本轮踩的坑
      （区名歧义、seed 城市反查、`GET /activities` 与 `/geo/districts`
      两套城市参数语义并存的技术债、seed 回滚会残留杭州活动）。
      **验证**：新增段落含「症状 / 根因 / 修法」三段式（与该文件既有条目同构）。

- [x] 7.7 `docs/runbooks/local-dev.md` 补：`DEFAULT_CITY_CODE` 可配置说明 +
      「回滚后库里会残留杭州活动」的清理提示。
      **验证**：文档里的变量名与 `.env.example` **逐字一致**。

## 8. 收尾验证与归档前自测

- [x] 8.1 `pnpm typecheck` · `pnpm lint` · `pnpm test` 全绿；
      `node scripts/spec-validate.mjs` 通过；
      `npx openspec validate --all --strict` 全过；
      `pnpm test:e2e --workers=1` 全绿。
      **验证**：贴真实输出与退出码（**不许只写「通过」**）。

- [x] 8.2 **跨边界冒烟**：`pnpm --filter @citybuddy/api smoke`
      （真登录 → 真打业务端点 → 断言关键约束没丢）。
      ⚠️ smoke 会起真服务，**跑之前先停掉手工起的实例**（抢 3000 端口）。
      **验证**：smoke 退出码 0。

- [x] 8.3 **归档前自测**（`harness/conventions/pre-archive-qa.md`）：
      按 5 条被改的 Requirement 逐条走查，报告写进 `qa-report.md`，**P0 必须为空**。
      ⚠️ 重点验证「上海行为逐字节不变」与「q01 期望值不变」这两条。
      **验证**：报告里每条 Requirement 都有走查结论与证据。

## Workflow follow-up

- `/opsx:archive 0012-hangzhou-city-support` —— 归档并把 5 条被改的 Requirement
  合入对应主规格（`account-and-identity` / `activity-discovery` /
  `c-end-entry` / `c-end-plaza` / `c-end-create`）。
  ⚠️ **主 specs 仍是 14 份**（本轮**不新增能力目录**，
  只是给既有能力加 Scenario）。
- 归档**必须等用户明确发话**（见 `docs/handoff/` 的会话交接约定）。
- 归档合并后**再回到 0009b**（作品集文档）—— README / demo / 评测报告
  要基于**双城**的最终形态写，否则返工。

### 留下的 Action Item（均 P2，无 P0 —— 详见 `qa-report.md` §5）

1. 补一条 e2e：发局选杭州的区 → 发布 → `GET /activities/{id}` 的
   `city`/`cityCode` 是杭州（「发布后城市与所选区域一致」目前只有单测）。
2. 补一条单测钉住「冷启动城市的区名白名单为空 ⇒ 只按城市过滤」。
3. **技术债 ⑪ 升级记录**：dense 通道应用层过滤的触发条件原本写「活动量 > 1 万」，
   **第二座城就已经可见**（纯通道对照组的 MRR 变化即证据）。
   修法 = 把候选集条件下推到 SQL —— **独立 change**，本轮不做。
4. `GET /activities?city=`（中文名）与 `GET /geo/districts?cityCode=`（编码）
   两套城市参数语义并存 —— 统一要**独立 change**（改前者是破坏性变更）。
5. B 端看板**不分城市**（全平台聚合）—— 独立需求，本轮不做
   （已写进 roadmap 的「跨模块的待办」表）。
6. **MiniMax 密钥的 401→402 排查**（key 类型与 `base_url` 的配对）——
   **Owner 2026-12-19 明确：不混进本次代码提交**，另查。
