# 0012-hangzhou-city-support 收尾交接（2026-12-19）

> 写法约定见 [`_template.md`](_template.md) 与
> [`harness/conventions/session-handoff.md`](../../harness/conventions/session-handoff.md)。
> 已写进归档件 `design.md` / `qa-report.md` 的只指路，不重抄。

**状态**：分支 `feat/0012-hangzhou-city-support`，2 commit（起草 + 实现），
**已归档**（`openspec/changes/archive/2026-12-19-0012-hangzhou-city-support/`，
5 条 Requirement 各加 Scenario 到既有能力，**主 specs 仍是 14 份**）。
**下一步**：开 PR → 等 CI 绿 → **不自行合并**（Owner 2026-12-19 指令）。

## 0. 三十秒版

MVP 地理范围从「**仅上海**」扩为「**上海 + 杭州**」。
**不做 GPS、不做公里级距离**，仍按「城市必选、区域可选」。

⚠️ **本轮的真难点不是「加个区名」，是「区名会重名」**：
上海有「浦东滨江」「徐汇滨江」（**地名**），杭州有**行政区「滨江」（330108）**。
原来的意图提取是**全局**匹配（`knownDistricts.find(d => query.includes(d))`），
杭州活动一入库，「周末滨江羽毛球」（评测集 q01，本指上海浦东）就被解析成杭州滨江，
而 `cityCode` 仍是上海 ⇒ 结构过滤「城市 + 区域」同时生效
⇒ **上海的活动被全部滤掉、q01 归零**。已实测复现。

修法：新增 `districtCodeOfInCity(name, cityCode)` 作为**唯一**解析入口，
**AI 路径与规则路径共用**（各写一份会出现「AI 能识别、降级路径识别不了」的不一致）；
未命中就**丢弃区约束、只按城市过滤**（沿用规格既有的「区域取值非法」降级路径）。
`knownDistricts` 与传给 AI 的 `known_districts` 白名单**都按城市切片**。

其余交付：区划字典**表驱动**（但对外仍是扁平数组、城市在前 —— 前端分组逻辑零改动）；
`GET /geo/districts` 加**可选** `cityCode`（**不传时响应逐字节不变**）；
C 端发局页去掉写死的 `"上海"` 兜底；广场加**城市筛选**（默认 = 常住城市）；
seed 的城市**按区反查** + 5 条真实杭州活动；评测集加 3 条杭州 query。

验证：typecheck ✅ · lint ✅ · 单测 **1083**（原 995，+88）·
e2e **80 passed / 2 skipped**（原 79，+1）· smoke 全链路 ✅ ·
`openspec validate --all --strict` **14/14**（归档后）· 归档前自测 **P0 为空**。

## 1. 执行顺序

1. 规划件（`/opsx:propose`）→ proposal / specs / design / tasks
2. 字典与反查（`districts.ts`）→ **后面每一组的前提**
3. 意图提取按城市收窄（`intent.ts` + `ai-contract.ts` + `discovery.service.ts`）
4. `/geo/districts` 可选参数 → `pnpm codegen`（**要数据库在跑**）
5. C 端（发局页去写死 + 广场城市筛选）
6. seed（城市反查 + 5 条杭州活动）
7. 单测 / e2e / 评测集 → 文档（PRD / roadmap / API 文档 / runbook / pitfalls）

## 2. 别改回去的（本轮新增，标清踩过还是预防）

1. **不要把区名解析改回全局的**（预防）：`districtCodeOfInCity` 是**唯一**入口。
   ⚠️ AI 路径（`ai-contract.ts` 的 `toIntent`）与规则路径（`intent.ts`）
   **必须共用它** —— 漏改一条就会出现「AI 在线时能识别、AI 挂掉降级后识别不了」。
2. **不要把 `knownDistricts` 改回全局的**（预防）：白名单按城市切片，
   否则 AI 可能返回别的城市的区名。⚠️ 白名单**仍来自「库里有活动的区」**
   （不是字典全集）—— 改成全集会让 AI 返回库里根本没有活动的区，
   结构过滤把候选全滤掉，**比现在更差**。
3. **不要把 seed 的城市改回逐条写死**（预防）：现在按 `districtCodeOf(a.district)`
   反查（`cityCodeOfDistrict`）。写死的话加下一个城市要么复制常量、
   要么手写城市 —— 都是下一个写死。
   ⚠️ 别名区也对：上海「临港」是浦东的别名（`310115`），
   **按编码反查**得到上海，没有别名歧义。
4. **不要给 `/geo/districts` 的 `cityCode` 参数改成必填**（预防）：
   不传时响应**必须与加参数之前逐字节相同** —— C 端登录页与发局页都走
   不传参路径，它们**一个字都不用改**就支持了新城市。
5. **不要用「按名字查它属于哪座城」去解析用户说的区名**（预防）：
   `districtCodeOf` / `cityCodeOf` 是**全局**的，只适合「与用户所在城市无关」
   的场景（seed 的城市反查、广场按城市名过滤）。
6. **⚠️ 不要在评测器里依赖 Postgres 对并列行的返回顺序**（**踩过**）：
   `eval-baseline.mjs` 原先的排序键是「得分 → 报名人数」，
   q15 的第 10 名在两条**三项全同**（`scheduled_at`/`enrolled_count`/得分）的
   活动之间并列 ⇒ 顺序落到**未定义**的行序 ⇒ **仅因插入 5 条杭州活动，
   q15 的 Recall 就从 1 翻成 0**。已加确定性 tie-break（**按 id**）。
   ⚠️ 用 id 不用费用/时间：id 稳定唯一，**不引入新的排序语义**。

## 3. 易错点（只留最容易踩的）

- **`pnpm codegen` 要数据库在跑** —— OpenAPI 生成器会把 Nest 应用整个起一遍，
  Prisma 连不上就报「生成失败」，容易被当成 codegen 工具坏了。
  详见 `docs/notes/pitfalls.md` 2026-12-18 第一条。
- **`/geo/districts` 的 `cityCode` 参数名用**编码**而不是中文名**（预防）：
  字典的主键是编码，中文名会重名。
  ⚠️ 但 `GET /activities?city=` 用的是**中文名**（既有语义，本轮**没改**）——
  两套并存是**已知技术债**，统一要独立 change（改前者是破坏性变更）。
- **seed 是 upsert —— 删 seed 条目不会删库里的行**（**踩过**）：
  回滚 0012 时要清杭州活动，得手动
  `delete from activities where city_code='330100'`（**只碰演示库**）。
  ⚠️ **不做删除迁移**（迁移会在生产库上跑）。

## 4. 环境 / 启动坑（只留会阻塞的）

- **Docker Desktop 会自己停** —— 本轮中途 Docker 没起，postgres 端口不通。
  用 `Start-Process 'D:\Program Files\Docker\Docker Desktop.exe'` 拉起来，
  等 `docker info` 成功（实测 ~1 分钟）。
- **跑评测前先清脏数据** —— `pnpm --filter @citybuddy/api clean:data`。
  不清的话 top10 里会出现「e2e 官方局」「官方冷启验证…」，
  **测的是脏数据**（2026-11-15 报告 §1 的坑，本轮又踩了一次）。
- **e2e 本地要 `--workers=1`**；跑完检查孤儿进程占 3000 端口
  （`netstat -ano | grep :3000` → `taskkill //PID <pid> //T //F`）。

## 5. 外部依赖（缺了会阻塞演示）

- **⚠️ MiniMax 密钥失效**：端点从 **401 变成 402**（`ai-service` 日志实测 141 次 402）。
  ⇒ **AI 口径评测（LLM 意图 / degraded 率）本轮未产出**，数字**引用 2026-11-15 存档**。
  ⚠️ **key 类型与 `base_url` 的配对问题另查**（Owner 2026-12-19 明确，不混进本次提交）。
- **embedding 端点已恢复 200**（DashScope `text-embedding-v4`）⇒
  规则版意图口径 + 稠密通道**可跑**，已产出 `evals/results/2026-12-19-retrieval.json`。
  ⚠️ **杭州 5 条活动原先没有向量**（seed 不算 embedding），
  用 `backfill-embeddings.mjs` 回填了（5/5 成功）——
  不回填的话稠密通道对杭州活动**整条缺席**。
- **演示账号**：`haolin.lin@citybuddy.internal` / `CityBuddy#Enterprise`（seed）。
- ⚠️ **4 个演示镜像被 `docker image prune -a` 清掉了**（0011 交接单就记了）——
  本轮**已重建**（`docker compose --profile full build` 退出码 0）。

## 6. 参考索引（不重抄，只指路）

- 方案与取舍：`openspec/changes/archive/2026-12-19-0012-hangzhou-city-support/design.md`
  （**D3 区名按城市消解** = 本轮核心 · D2 可选参数 · D5 seed 反查 · D6 评测口径）
- 归档前自测：同目录 `qa-report.md`（5 条 Requirement 逐条 · 3 个盲区 · **P0 为空** · 5 条 P2 Action Item）
- 任务与验证证据：同目录 `tasks.md`（37/37，每条带实测数字）
- 坑：`docs/notes/pitfalls.md` 2026-12-19 那三条（**区名重名** · **评测器不可复现** · **seed 是 upsert**）
- API 文档：`docs/api/README.md`「`GET /geo/districts` 的 `cityCode` 参数（0012）」

## 7. 下一会话开场白（0009b 作品集文档）

```
读 docs/handoff/2026-12-19-0012-hangzhou-city-support-收尾交接.md 的「三十秒版」与 §2。
0012（杭州城市支持）已归档（5 条 Requirement 加进既有能力，主 specs 仍 14 份），
随 PR 合并进 main。

接下来做 0009b（作品集文档）：README 讲清问题、架构与取舍、ADR ≥3、评测报告有数、demo 可跑。
⚠️ **0009b 的 WIP 已在分支 feat/0009b-portfolio-docs 上保留两个提交**
（14541ad 规划件 · b7a58b4 plan-status.mjs 重写）——
先 merge main 进去再继续，不要从零重写。
⚠️ **README / demo / 评测报告要按「双城」的最终形态写** —— 这正是 0012 插在 0009b 之前的原因。
⚠️ **pnpm plan 的 ③ 表仍读不到** —— 那个修复在 0009b 的 WIP 里（b7a58b4），
   合并 0012 之后要把它也带进 main（plan-status.mjs 改成按表头列名解析）。
⚠️ 评测报告用 evals/results/2026-12-19-*.json（clean DB、28 条 query），
   但 **AI 口径（LLM 意图 / degraded 率）本轮未重跑**（MiniMax 402）——
   要么补 key 后重跑，要么在报告里如实标注「引用 2026-11-15 存档」。
```
