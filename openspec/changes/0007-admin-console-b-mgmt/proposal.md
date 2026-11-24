# Proposal

## Why

B 端运营台（`apps/admin`）目前只有一个空壳：首页看板用**硬编码假数据**（`openRequests` / `activeOrders` / `helpersOnline` —— 那是另一个产品的字段），其余页面不存在。后端 `/admin/*` 接口倒是齐的，但运营人员**根本进不去**，而且有三个「接口在、能力不在」的死缺口：

1. **敏感词库是死控件** —— `sensitive_words` 表存在，`POST /admin/sensitive-words` 能写进去，但合规规则层（`moderation/sensitive-words.ts`）只认**代码里写死的静态词表**，从不读这张表 → 运营加的词对发局**零影响**。`trust-safety` 的 T2「按词库检测活动文案」在实现层没兑现。
2. **没有 B 端登录入口** —— 运营人员拿 C 端令牌也能调 `/admin/*`（`@Roles` 守卫确实拦得住，但入口本身不存在）；反过来，运营-only 账号**现在能调 C 端接口**，`account-and-identity` 的「运营账号不可用于 C 端」场景没兑现。
3. **看板与页面全是空的** —— 举报受理、强制下架、封禁、信用分纠偏这些能力后端都有，没有界面就等于没有。

12/01 投递口径（0003 + 0004a + 0005a + 0006a + 0008a-1 + 0008a-2）已全部达成，W4 必达项里 0006b 与 0008c-1 已提前完成。本轮补齐完整度层的 B 端，让 trust-safety 的 T2–T7 可操作、可演示。

## What Changes

- **B 端独立登录与鉴权**：新增 `POST /auth/login/admin`（手机号 + 验证码 → 校验运营角色 → 签发带 `operator`/`admin` 角色的令牌并回传角色）；B 端登录页 + httpOnly cookie 会话 + 未登录访问 B 端路由重定向；C 端接口补角色限定，运营-only 账号调 C 端返回 403
- **敏感词库真正生效**：词库从代码静态表搬进 `sensitive_words` 表，规则层保持「一组词 + 一组正则」的接口不变，把库中启用的词作为额外硬命中词传入；补停用端点（`enabled` 字段已存在，不改表）；发局路径带缓存，避免每次查库
- **运营看板接真实数据**：接入 `GET /admin/dashboard`，展示当日 DAU、今日发布量、AI 匹配成功率、AI 降级率、待处理举报数；修掉「DAU 把匿名匹配算成一个人」的口径问题
- **四个管理页面**：活动管理（列表 + 强制下架）、用户管理（列表 + 封禁 + 信用分人工纠偏）、举报处理（列表 + 处理）、敏感词管理（列表 + 新增 + 停用）；不可逆操作一律二次确认

**Out of Scope**：

- `0007c-official-activity`（官方活动发布）—— 独立 change，覆盖 `isOfficial` 写入与冷启动优先推
- `0010a-ai-debug-console`（AI 检索调试台）—— 独立 change，后端 `GET /admin/ai-debug` 已就绪，页面归 0010a
- 运营账号的增删改查界面 —— MVP 阶段运营角色由数据库 seed 或手动改 `users.roles`
- 消息审核、人工放行等更细的风控流程 —— PRD 明确 MVP 只做下架与封禁（trust-safety T7）
- 风控操作审计留痕 —— 本轮不记操作日志台账

## Capabilities

### New Capabilities

- `b-end-admin-console`：B 端运营台本身的登录与会话、访问控制，以及看板、活动管理、用户管理、举报处理、敏感词管理五个界面的完整交互与错误处理。

### Modified Capabilities

（无 —— `trust-safety`（T2 敏感词按库检测、T6 看板指标、T7 风控面限定）与 `account-and-identity`（A2 B 端独立登录、运营账号不可用于 C 端）的规格**已经写好了目标行为**，本轮是补实现层的缺口，不改规格文本。规格与实现的对照见下方「覆盖的规格需求」。）

## 覆盖的规格需求

| 规格                   | 需求                              | 本轮补齐哪一半                                                                 |
| ---------------------- | --------------------------------- | ------------------------------------------------------------------------------ |
| `trust-safety`         | T2 支持配置敏感词库               | **后端那一半**：词库搬进表、规则层读库、停用生效（原先运营加的词对发局零影响） |
| `trust-safety`         | T3 接受用户举报                   | 处理界面（提交那一环 0008c-1 已落地）                                          |
| `trust-safety`         | T4 运营可强制下架违规活动         | 下架界面                                                                       |
| `trust-safety`         | T5 运营可封禁违规用户             | 封禁界面                                                                       |
| `trust-safety`         | T6 展示 AI 匹配成功率与降级率     | 看板界面（后端聚合已就绪，口径有瑕疵需修）                                     |
| `trust-safety`         | T7 运营风控操作面限定为下架与封禁 | 界面只暴露这两个 + 纠偏/举报/词库，不出现消息审核                              |
| `account-and-identity` | A2 B 端运营账号独立登录           | 独立登录端点 + 登录页 + 会话 + C 端角色限定                                    |
| `activity-feedback`    | T1 维护用户信用分（人工纠偏）     | 纠偏界面（后端已就绪）                                                         |

## Impact

- **后端**（`apps/api`）：
  - `modules/auth` —— 新增 `POST /auth/login/admin`；`loginWithSms` 拆出「按手机号查已有账号」的能力（**不能**像 C 端那样 upsert 建号，否则任何手机号都能在 B 端建出一个 operator 候选账号）
  - `modules/moderation` —— 规则层接入数据库词库 + 缓存
  - `modules/admin` —— 补敏感词停用端点；看板 DAU 口径修正
  - C 端控制器 —— 补 `@Roles("member", "host")`（`auth.controller.ts` 走 `@Public()` 放行，不受此限）
- **前端**（`apps/admin`，Next.js 15 App Router + React 19 + Tailwind）：登录页、看板页、活动管理页、用户管理页、举报处理页、敏感词管理页、共享的确认弹窗与操作按钮
- **契约**：`packages/shared` 增 B 端登录响应的 Zod schema；**改完必须跑 `pnpm codegen`** 同步 `packages/api-client`
- **数据库**：**无 schema 变更** —— `users.roles`、`sensitive_words` 表与 `enabled` 字段都已存在
- **文档**：`apps/admin/README.md`（启动与登录方式）、`docs/api/README.md`（新增端点）、`docs/handoff/README.md`（索引）
