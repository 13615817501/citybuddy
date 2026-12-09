# Proposal

## Why

`isOfficial` 这条链现在是**只读不写**的半成品：

- 契约里有（`ActivitySchema.isOfficial`）、库里有（`activities.is_official`）、C 端有（广场横幅 + 卡片「官方认证」徽章 + 详情页信任标）、检索里也有（冷启动排序官方优先，[`discovery.service.ts:321`](../../../apps/api/src/modules/discovery/discovery.service.ts)）—— **唯独没有写入路径**。全库能把 `isOfficial` 写成 `true` 的地方只有 `apps/api/prisma/seed.ts`。

三个直接后果：

1. **PRD §4.2 的冷启动策略在真实运营场景下是空的**。「活动稀少时优先推荐官方种子活动」这条规则 0003 就实现并测过了，但运营**没有任何手段**新增一条官方活动 → 冷启动永远只吃 seed 里那一条。而 seed 的时间锚定「最近的周六」（`seedAnchor`），演示窗口一过它就变成已结束、从广场消失，横幅落到兜底文案。规则在、数据源不在，等于规则没上线。
2. **官方身份在数据层是假的**。现有那条官方种子局（`00000000-0000-4000-8000-000000000001`）挂的 host 是普通用户「羽毛球搭子阿强」（`creditScore: 82`）。C 端给他挂了「官方认证」徽章，但库里他和其他用户没有任何区别 —— 徽章是凭 `isOfficial` 一个布尔值发的，而这个布尔值谁能写、写给谁，完全没有约束。
3. **B04 设计稿一直没落地**。`apps/admin/src/components/admin-sidebar.tsx` 里明确留着话：「导航里没有『官方种子活动发布』与『AI 意图检索调试台』—— 设计稿画了，但它们分别归 `0007c` 与 `0010a`；现在放进来就是死导航项」。

`docs/plan/roadmap.md` 模块总表第 14 行 `0007c-official-activity`（设计稿 B04，估 1.0 人日，可归档最低条件「运营能发官方活动；`isOfficial` 落库；冷启动能优先推它」）就是这一格；「跨模块的待办」表里也挂着「**`isOfficial` 字段写入 + B 端发布官方活动权限**」。

> ⚠️ **可归档最低条件的第三条已经达成了**（冷启动优先推官方 = `0003` 的 `applyColdStartOrder`，单测在 `discovery.service.spec.ts:203-205`）。本轮真正要做的是前两条 + 让第三条**有数据可推**。

## What Changes

1. **官方发布身份落成真实用户**（数据模型变更）—— `users` 加 `is_official_host` 布尔列；seed 建 3 个官方宿主账号（搭子俱乐部 / 周末运动分会 / 探店体验社），并把现有那条官方种子局从「阿强」改挂到俱乐部。从此「谁有资格当官方身份」是**可查的数据库事实**，不是昵称白名单。
2. **B 端发布官方活动** —— `POST /admin/activities`，**复用** `ActivityService.create()` 的整条链路（必填校验 / 文本合规 / 封面图视觉判定 / 三个自由文本字段过规则层 / embedding 后台同步），`isOfficial` 由服务端**强制**为 `true`（不接受客户端传），`hostId` 必须是 `is_official_host=true` 的账号。
3. **草稿与上线** —— 发布时 `status` 可取 `draft` / `open`；`POST /admin/activities/:id/publish` 把草稿推上线。`DRAFT` 已在 Prisma 枚举与共享契约里，且 C 端列表只查 `status IN (OPEN, FULL)`（`activity.repository.ts:19`）→ **草稿物理上漏不到 C 端**，不需要额外过滤。
4. **B 端 AI 帮写** —— `POST /admin/activities/copywriting` 转调同一个 `ActivityService.copywriting()`，沿用 `engine: "ai" | "fallback"` + `degraded` 的降级语义（AI 挂了回显运营自己写的内容，**不编一段**）。
5. **B 端封面图直传** —— `POST /admin/activities/cover-upload-url`，归属登记到**操作的运营账号**（不是官方宿主），发布时按运营账号校验归属 —— 技术债 ⑰ 的护栏在 B 端一样生效。
6. **官方局监控数据** —— `GET /admin/activities` 增 `isOfficial` 过滤并返回招募进度；新增「进行中官方局数 / 今日新增官方局数」两项**能真算**的指标。
7. **B04 页面** —— `apps/admin/src/app/(console)/official-activities/page.tsx`：左侧发布表单 + 右侧真实监控；侧边栏补「官方种子活动发布」导航项（并删掉那段「等 0007c 落地再加」的注释）；发布上线走确认弹窗（影响他人 → 按 `harness/conventions/frontend-ui-conventions.md` 要二次确认）。

## 设计稿 B04 的冲突处置（逐条）

> 依据既有红线：**设计稿与契约冲突一律「不显示、不编数字」**。
> 下面每一条都是「稿上画了、本轮不做、且页面上也不画」—— 画了就是 0007 T2 那种**死控件**
> （看起来能点、点了没反应），比不画更糟。

| 设计稿上的东西                                                                       | 处置                                     | 理由                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 「🙋【暗号集合】到前台报『CityBuddy 666』」                                          | **不做，不画**                           | 暗号机制在 `0006b` 已**整套删除**（`SecretCodeSchema` / `SECRET_CODE_POOL` / `secret_code` 两列 / `SecretCodeKind` 枚举 / 端点 / C 端 UI / e2e mock 全清）。对应字段是**集合特征** `meetingFeature` —— 表单收它，但界面与文案一律不出现「暗号」字样。稿里那段 AI 文案模板是陈旧内容，不照抄 |
| 「导出群名单」/「复制并导出微信群名录」/「已组局建群」                               | **不做，不画**                           | 撞 PRD 合规硬约束：MVP 不做平台内即时聊天、禁止明文展示微信号/二维码。平台**没有「群」这个概念**。C 端团长视角的报名表导出已在 `0008c-2` 落地（显式 SELECT 排除紧急联系人），B 端不再做一份                                                                                                 |
| 「微信内容安全 API 自动扫描通过 (msgSecCheck 2.0)」「色彩饱和度…100% 通过」          | **换成真实结果**                         | 平台没接微信内容安全 API，用的是自研规则层 + 视觉模型。改为显示**真实的合规检测结论**（通过 / 命中哪几类 / 已降级），不挂没接过的第三方徽标                                                                                                                                                 |
| 「GPT-4o + CityBuddy Tone」标签                                                      | **不显示**                               | 项目实际走 Claude SDK / MiniMax。只显示「AI 帮写」+ 成功/降级状态，不标模型名                                                                                                                                                                                                               |
| 「平均满员耗时 4.2h / 提速 34%」                                                     | **不显示**                               | 库里**没有满员时刻** —— `enrolled_count` 只有当前值，没有变更历史，算不出「耗时」，更算不出「提速」                                                                                                                                                                                         |
| 「带动真实新用户 68 人 / 占新增 52%」                                                | **不显示**                               | **没有归因链路** —— 注册来源没有记「从哪个官方局来」，这个数字只能编                                                                                                                                                                                                                        |
| 「成局转化健康度 88% / 目标 80% / 履约报到率 98.2%」                                 | **不显示**                               | 没有目标值配置，没有「健康度」定义；履约报到率虽可从 `EnrollmentStatus.ATTENDED` 算，但**只限官方局样本**时分母极小，显示出来是噪音                                                                                                                                                         |
| 「成局最低门槛 4 人」                                                                | **不显示**                               | 契约无 `minQuota` 字段（招募规模上限 = `capacity`，有）                                                                                                                                                                                                                                     |
| 「小程序首页瀑布流置顶」/「AI 意图检索优先匹配 (1.5x)」两个开关                      | **不做，不画**                           | 那是**新的排序加权能力**，属检索链路（`0003` / `0010a`），契约无字段。冷启动的「官方优先」已实现且**不需要开关** —— 加个开关等于给一个不存在的能力放假控件                                                                                                                                  |
| 「批量导入下周官方种子活动（CSV）」                                                  | **不做，不画**                           | 无契约、无排期模型、无高德批量校验，超本轮范围                                                                                                                                                                                                                                              |
| 「高德地理位置选点 (Venue POI)」+ 地图标注按钮                                       | **不做，不画**                           | 无地图 SDK。`latitude`/`longitude` 两列虽在库里，但 schema 注释明说**当前没有任何查询读它们**（检索走 BM25 + 区划/地址文本）→ 收坐标等于逼前端编数据。地点收「城市 + 区 + 详细地址」，与 C 端发局页一致                                                                                     |
| 「AI 智能裁切微调」                                                                  | **不做，不画**                           | 无此能力                                                                                                                                                                                                                                                                                    |
| 「预览小程序端卡片」浮层                                                             | **本轮不做**                             | 要 1:1 复刻 C 端卡片，且稿里的「AI 推荐度 98%」是编的。若要做另开一轮，浮层必须 ≥ `z-50`（规范 §3）                                                                                                                                                                                         |
| 三个官方身份的副文案（「综合类 / 破冰组队」「羽球/飞盘/滨江跑」「早午餐/特调咖啡」） | **不显示稿原文**；副行改画**真实活跃度** | 契约里没有稿上那句描述。身份卡显示契约有的：昵称（允许换行，不截断）+ 头像 + `publishedOfficialCount`（曾上线官方局数，验收第三轮补进契约，一条 `_count` 带出）；信用分退到右上角 ⭐ 角标 —— 三个身份同分时它没有区分度，活跃度有                                                           |
| 「官方认证信用标签已预载 (+200履约分)」                                              | **不显示**                               | 信用分上限是 100（`hostCreditScore: z.number().min(0).max(100)`），「+200 履约分」在契约里不存在                                                                                                                                                                                            |
| 「禁词拦截器: Active」「pgvector: Ready」「实时流处理中」                            | **不做，不画**                           | 装饰性状态灯，没有对应的真实探测（后端从未接过 Redis；pgvector 就绪与否没有健康检查端点）。0007 已经在这类假指标上栽过一次                                                                                                                                                                  |

**保留并实现的**（稿上有、契约也有）：官方身份选择、活动主题、活动分类、日期与时段、地点、招募总人数、费用分摊形式（`feeMode` + `feeCents`）、封面海报上传、AI 帮写文案、暂存草稿 / 立即发布、右栏「进行中官方局 / 今日新增」两项指标、官方局招募进度条（`enrolledCount ÷ capacity`）。

**稿上没画但本轮要加的**：团长联系方式（`hostContactPhone`，选填）—— 官方局的报名者同样需要能联系到领队（`enrollment` E5），字段与加密链路 `0008c-1` 已就绪，表单里不填就等于官方局没有联系方式。

## 一处需要写明的取舍：官方内容要不要过合规检测？

**要过，不豁免。**

理由：官方局一样展示给 C 端用户，运营账号被盗或误粘贴一段引流文案的后果**比用户发局更严重**（平台自己在发违规内容，且带官方徽章）。实现上直接复用 `ActivityService.create()`，天然继承「规则层 + 语义层 + 封面图视觉判定 + `venueNotes`/`equipmentNotes`/`meetingFeature` 逐个过规则层」。语义层不可用时按现有降级语义走（以规则层为准 + 记降级），**不为官方内容开特例**。

这也与既有记忆一致：**存量字段不是后门** —— 补风控规则时不能把某条路径豁免出去。

## Capabilities

### New Capabilities

（无 —— 不新建能力目录）

### Modified Capabilities

- **`activity-publishing`** —— ADDED 一条 Requirement「运营可发布官方活动」：官方身份限定、`isOfficial` 由服务端强制、草稿与上线两段式、官方内容同样过合规检测、非运营角色不可调用。
- **`b-end-admin-console`** —— ADDED 一条 Requirement「官方种子活动发布页」（B04 的可观察行为与错误处理）；**MODIFIED**「B 端管理操作面限定」。
  > ⚠️ 那条 Requirement 原文写的是「系统 SHALL **只**向运营人员提供强制下架活动、封禁用户、调整信用分、处理举报与维护敏感词库这些操作」—— 加了「发布官方活动」之后**必须完整重述整条**，否则主规格自相矛盾（`openspec/config.yaml` rules.specs：MODIFIED 必须完整重述，不能只写差异）。

### 不改的能力

- **`activity-discovery`** —— D4「冷启动优先推荐官方活动」`0003` 已实现并有单测，本轮只是**给它数据源**，规格文本不动。
- **`trust-safety`** —— T2 敏感词库按库检测已生效，官方内容复用它，规格不动。
- **`enrollment`** —— 官方局的报名走完全相同的链路（名额原子占用、免责协议、紧急联系人），无差异，规格不动。

## 覆盖的规格需求

| 规格                  | 需求                         | 本轮                                                                |
| --------------------- | ---------------------------- | ------------------------------------------------------------------- |
| `activity-publishing` | **新增**：运营可发布官方活动 | 写入路径本体（端点 + 官方身份限定 + 强制 `isOfficial` + 草稿/上线） |
| `activity-publishing` | P1 校验发局必填信息          | **复用**（同一个 `create()`，官方发布不绕过任何一条校验）           |
| `activity-publishing` | P2 发布前文本合规检测        | **复用且不豁免**（见上方取舍）                                      |
| `activity-publishing` | P3 支持 AI 帮写文案          | **复用到 B 端**（新增 admin 路由转调同一 service）                  |
| `activity-publishing` | 支持封面图直传               | **复用到 B 端**（归属登记到运营账号，护栏照旧生效）                 |
| `b-end-admin-console` | **新增**：官方种子活动发布页 | B04 界面                                                            |
| `b-end-admin-console` | T7 B 端管理操作面限定        | **MODIFIED**（操作清单加「发布官方活动」，整条重述）                |
| `activity-discovery`  | D4 冷启动优先                | 已实现（`0003`），本轮给它数据源 —— **不改规格**                    |
| `trust-safety`        | T2 支持配置敏感词库          | 已实现（`0007`），官方内容一并纳入 —— **不改规格**                  |

## Impact

- **数据库**：一次迁移 —— `users` 加 `is_official_host boolean NOT NULL DEFAULT false`。
  **非破坏性**：新列带默认值，存量行全为 `false`，无回填、无需停机。
  seed 改动：建 3 个官方宿主 + 把 `...-000000000001` 的 `hostId` 改挂俱乐部 + 加一条 seed 守卫（「每条 `isOfficial=true` 的活动，其 host 的 `is_official_host` 必须为 true」，不满足就抛 —— 与 seed 现有的「已结束守卫」同一手法）。
- **契约**（`packages/shared`）：新增 `OfficialHostSchema`、`AdminCreateActivitySchema`、官方局指标 schema。
  **无破坏性变更** —— 全是新增，`ActivitySchema` 一个字段都不动（`isOfficial` 早在里面）。改完跑 `pnpm codegen` 同步 `packages/api-client`（**必须排在后端端点落地之后**，OpenAPI 是从 NestJS 应用生成的）。
  ⚠️ B 端契约有**两份**（NestJS DTO + `packages/shared` 的 Zod，因为 `apps/admin` 不依赖 api-client）→ 沿用 0007 的做法，在 `dto-drift.spec.ts` 加双写防漂移断言。
- **后端**（`apps/api`）：
  - `AdminModule` 导入 `ActivityModule`（它已 `exports: [ActivityService, ...]`）
  - `ActivityService.create()` 加**可选**第三参 `options?: { coverOwnerId?; isOfficial?; status? }`，默认值 = 现有行为 → **C 端调用点一行不改**，`activity.service.spec.ts` 应当原样全绿
  - `admin.controller.ts` 加 6 个端点；顺手把 `listActivities` 里的 `status.toUpperCase() as never` 换成显式枚举映射（0007 3.4 修过同一问题，这是漏网的那处）
  - 日界计算**复用** 0007 的东八区 `startOfToday()`，不重写一份（0007 4.2 在这上面栽过：少减 8 小时偏移）
- **前端**（`apps/admin`）：新页面目录 `official-activities/`（page + actions + 若干 Client Component）、侧边栏导航项、`lib/paths.ts` 加 6 条路径、`lib/labels.ts` 复用已有的 `DRAFT: "草稿"`。
  布局遵循 `harness/conventions/b-end-layout.md`：页面级自然滚动（body 唯一滚动条）、顶栏 `z-30` / 侧边栏 `z-40` / **浮层 ≥ `z-50`**（现有 `confirm-dialog.tsx` 是 `z-[60]`，直接复用）。`scripts/check-b-end-layout.mjs` 已接入 admin lint，违规即红。
- **文档**：`docs/api/README.md`（6 个新端点 + 错误码）、`apps/admin/README.md`（新页面 + 官方宿主账号说明）、`docs/plan/roadmap.md`（第 14 行状态 + 关闭「跨模块的待办」里 `isOfficial` 那一行 + 标注实际人日与估 1.0 的差额）、`docs/handoff/README.md`（当前模块换 0007c）、`docs/notes/pitfalls.md`（有新坑当场记）。
  本轮改了 Prisma schema + 接口 → 按 `harness/conventions/config-docs-sync.md` 逐条核对。
- **人日**：roadmap 估 **1.0**，实际约 **2.0–2.5**（官方宿主迁移与 seed 守卫、草稿+上线两段式、6 个端点、B04 整页、e2e b04 + smoke 真链路）。**仍在「模块 ≤ 2.5 天」上限内**，但与 `0008a-1` / `0008c-1` 一样属于**原估偏低**，差额与原因在归档时写回 roadmap（与既有做法一致）。
