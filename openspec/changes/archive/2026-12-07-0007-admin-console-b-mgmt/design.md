# Design

## Context

后端 `/admin/*` 的 12 个接口已就绪（`apps/api/src/modules/admin`），`sensitive_words` 表与 `users.roles` 字段都在 schema 里。B 端（`apps/admin`）只有一个 Next.js 空壳：首页用硬编码假数据，字段还是别的产品的（`openRequests` / `activeOrders` / `helpersOnline`）。

三个「接口在、能力不在」的缺口，是本轮的设计焦点：

| 缺口              | 现状                                                                                                                                                                                               | 后果                                                             |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 敏感词库是死控件  | `POST /admin/sensitive-words` 写进 `sensitive_words` 表，但规则层 `matchSensitiveWords()` 只读**代码里写死的静态词表**（`HARD_BLOCKED_WORDS` / `CONTACT_PATTERNS` / `TRAFFIC_KEYWORDS`），从不查库 | 运营加的词对发局**零影响**，T2「按词库检测活动文案」没兑现       |
| 没有 B 端登录入口 | 只有 C 端的 `login/wechat` 与 `login/sms`，后者返回**不含角色**的纯令牌                                                                                                                            | 运营进不去；且 `login/sms` 会给陌生手机号 **upsert 建号**        |
| C 端没有角色限定  | 只有 `admin.controller.ts` 标了 `@Roles("operator","admin")`，C 端控制器一律无限定                                                                                                                 | 运营-only 账号能调 C 端接口，违反 A2 的「运营账号不可用于 C 端」 |

已有的鉴权骨架（可直接复用，不推倒重来）：

- `JwtAuthGuard` 是全局 `APP_GUARD`，默认所有接口要鉴权，`@Public()` 显式放行
- `RolesGuard` 也是全局 `APP_GUARD`，用 `getAllAndOverride` 读 handler → controller 的 `@Roles`，**没标就放行**
- `jwt.strategy.ts` **每次请求都从库里读 `user.roles`** → 改角色**立即生效**，不需要重发令牌
- `auth.service.ts` 的 `issueTokens(userId, roles)` → JWT 载荷是 `{ sub, roles }`

## Goals / Non-Goals

**Goals:**

- 运营人员能从 B 端登录页登录并进入后台；非运营账号在**登录那一刻**就被拒（不是进了后台才看到报错）
- 运营-only 账号调 C 端接口返回 403
- 敏感词库里启用的词**真的拦住发局**；停用后不再拦
- 看板显示的是真实指标，看得懂、口径说得清
- 五个界面的错误路径都有明确提示，不出现「点了没反应」

**Non-Goals:**

- 运营账号的增删改查界面（角色靠 seed 或手改 `users.roles`）
- 风控操作审计留痕（操作日志台账本轮不做）
- 消息审核、人工放行等更细的风控流程
- 官方活动发布（`0007c`）、AI 调试台（`0010a`）

## Decisions

### D1: B 端登录用**独立端点** `POST /auth/login/admin`，且**不建号**

**选择**：新增 `POST /auth/login/admin`，入参手机号 + 验证码。流程：

1. 校验验证码（沿用 `loginWithSms` 的开发期固定码 `123456` 与生产拒绝逻辑）
2. 按 `phoneHash` **查已有账号** —— 查不到 → 401 `ADMIN_ACCOUNT_NOT_FOUND`，**不创建**
3. 该账号 `roles` 不含 `operator` / `admin` → 403 `ROLE_REQUIRED`
4. 通过 → `issueTokens(user.id, user.roles)`，返回 `{ accessToken, refreshToken, expiresIn, user: { id, nickname, roles } }`

**备选方案**：

- **复用 C 端 `login/sms`，前端解 JWT 看 roles**：拒绝。① 解 JWT 是「客户端自己判断」，不是服务端裁决 —— 真要把关就得在后端再查一次角色，等于白做一遍；② `login/sms` 是 upsert，陌生手机号会被**建出一个账号**，B 端入口不能有这种副作用（否则任何人拿任意手机号 + 固定码就能建号，再想办法提权）。
- **独立的 `admin_accounts` 表 + 密码**：拒绝。MVP 阶段多一套账号体系就多一套注册/找回/停用逻辑；`users.roles` 已经能表达「这个账号是运营」，一个身份体系够用。

**实现要点**：

- `AuthService` 拆出 `findByPhone(phone)`（只查不建），`loginWithSms` 继续用 upsert 保持 C 端行为不变
- `loginWithAdmin(dto)` 复用验证码校验但**只查不建**
- `AdminLoginResponse` 进 `packages/shared` 的 Zod schema → `pnpm codegen` 同步 api-client

### D2: C 端角色限定用**控制器类级** `@Roles("member", "host")`

**选择**：给 C 端控制器加类级 `@Roles("member", "host")`。`RolesGuard` 已全局注册，`getAllAndOverride` 会把类级元数据覆盖到方法级 —— 一行装饰器覆盖整个控制器。

**要加的**（7 个）：`activity` · `activity-feedback` · `discovery` · `emergency-contact` · `enrollment` · `report` · `user`
**不能加的**：

- `auth` —— 登录端点是 `@Public()`，加了就没法登录
- `geo` —— **建号前**就要用（授权登录页选常住区），`@Public()`
- `health` —— `@Public()`

**⚠️ 必须先修 `RolesGuard` 的一处隐患**：它**不认 `@Public()`**。只要控制器上有 `@Roles`，公开接口也会被拦。现在靠「不给公开控制器加 `@Roles`」绕过去，但这是个陷阱 —— 以后谁给 `geo` 加了 `@Roles` 就会当场炸登录。

**改法**：`RolesGuard` 里先读 `IS_PUBLIC_KEY`，公开路由直接放行。这样「类级 `@Roles` + 个别方法 `@Public()`」是安全的组合。

**角色组合**：`roles` 是数组，`["member","operator"]` 的账号**两边都能用**；`["operator"]`（仅有运营角色）**只能进 B 端** —— 正是 A2 场景要的行为。seed 的演示运营账号给 `["member","operator"]`，让人能两边都演示。

**⚠️ seed 的 upsert `update` 分支也要写 roles** —— 原来写 `update: {}`，改了角色对已建好的库**不生效**；而且原值只有 `["operator","admin"]`（**没有 `member`**）→ 加上 C 端的 `@Roles` 限定后，那个账号**连 C 端都登不进**。

**备选方案**：

- **全局守卫按路由前缀分流**（`/admin/*` 要运营角色，其余要 member）：拒绝。隐式约定不如显式装饰器；新增控制器时容易漏。
- **运营侧另起一个守卫**（`OperatorGuard`）：多一个概念，`RolesGuard` 已经能表达。

### D3: B 端会话用 **httpOnly cookie**，不放 localStorage

**选择**：登录页提交 → Server Action 调后端 → 拿到令牌写入 **httpOnly cookie** → 重定向到首页。

**为什么 cookie 而不是 localStorage**：B 端是 Next.js **Server Component** 架构 —— 列表页在服务端取数，令牌必须在服务端拿得到。localStorage 只有浏览器能读，服务端读不到（除非额外做一个「把 token 传给服务端」的桥，那等于把令牌暴露给 JS）。httpOnly cookie 由浏览器自动随请求带上，且 JS 读不到。

**实现要点**：

- cookie：`httpOnly` · `sameSite=lax` · `secure`（生产）· 路径 `/`
- `middleware.ts` 拦无 cookie 的 B 端路由 → 重定向 `/login`
- Server Component / Server Action 从 `cookies()` 读令牌，透传给 `apiFetch(path, { token })`
- 令牌写进 cookie 时**不回显到页面**；也不写进 localStorage

**备选方案**：

- **服务端 session 表**（cookie 只存 session id）：更安全（可即时吊销），但要多一张表 + 一层实现 + 吊销逻辑，MVP 阶段收益不抵成本。留作后续。
- **JWT 直接存 localStorage + 客户端 fetch**：要放弃 Server Component 取数，或加一层「把 token 传给 server action」的桥 —— 多此一举。

### D4: 敏感词库搬进表，**规则层接口不变**，DB 词作为额外硬命中词

**选择**：`matchSensitiveWords(text, extraWords)` —— 保持它原本的形态（「一组词 + 一组正则」），多接一组来自数据库的词。

**分工**：

- **代码里的静态词表保留**（`HARD_BLOCKED_WORDS` / `CONTACT_PATTERNS` / `TRAFFIC_KEYWORDS` / `SELF_SUFFICIENT_TRAFFIC_KEYWORDS` / `TRAFFIC_ACTIONS`）—— 它们是**兜底**：AI 挂了也拦得住，纯本地匹配、没有超时。`sensitive-words.ts` 顶部的注释已经写明「这一层必须留在业务后端」「AI 挂了也拦得住」。
- **数据库词库是运营可配置的增量** —— 两者**合并后一起匹配**。

**DB 词按「硬命中」处理**（单独出现即拦），不是「引流组合」。理由：运营是明确知道这个词违规才加进来的；组合规则是为「通用关键词 + 动作」的语境设计的，套到具体词上反而会漏。

**误伤防线**：运营加错词会误伤正常发局 → ① 分类字段（`category`）便于事后回溯；② 停用功能（D5）；③ 界面上的停用确认文案写明影响面。

**备选方案**：

- **把静态词表也搬进表**：拒绝。静态表是**保底**，进了表就变成「DB 读挂了 = 规则层失效」，AI 不可用时连硬命中都没了 —— 那正是这层存在的理由。
- **DB 词走「引流组合」**：漏检。运营加「赌博」这种词时，单独出现就该拦。

**实现要点**：

- `ModerationService.checkText()` 在调用 `matchSensitiveWords` 前取词库 → 传入
- `matchSensitiveWords` 的返回值（`hits` / `categories`）形状不变，只多一批来源
- 词库为空 / 读取失败 → **降级为只查静态表**，绝不因为词库读不到就放行一切

### D5: 敏感词停用用**软禁用**（`enabled = false`），端点 `PATCH /admin/sensitive-words/:id`

**选择**：`PATCH /admin/sensitive-words/:id` 改 `enabled`。表里**已经有这个字段**，不用迁移。

**备选方案**：

- **物理删除**（`DELETE`）：误删不可恢复，运营手滑就少一个词。软禁用可逆 —— 误操作改回来就行。
- **新增 `disabledAt` 时间戳**：能知道什么时候停的，但本轮没有审计台账要读它 —— YAGNI。

**实现要点**：

- `admin.service.ts` 的 `addSensitiveWord` 已用 upsert 且 `update` 分支写 `enabled: true` → 重新新增即恢复启用，语义正好
- 停用后**立刻**不再参与匹配（依赖 D6 的缓存失效）

### D6: 词库读缓存用**进程内缓存**，运营改动时主动失效

**选择**：发局路径每次都查 `sensitive_words` 表太浪费。启用中的词表缓存在**进程内**，TTL 60 秒；运营新增 / 停用 / 恢复时**主动清缓存**。

> ⚠️ **本条在实现阶段改过一次**（原方案是 Redis）：
> 原方案写「`ioredis` 已在 `apps/api/package.json`（限流服务在用），不引入新依赖」——
> **这个事实是错的**：`ioredis` 虽在依赖里，但**整个后端从未接过 Redis**
> （`discovery/rate-limit.service.ts` 的注释明说「`ioredis` 虽已在依赖里，但整个服务还没接过 Redis」，
> 它为此选了内存计数）。CI 的 e2e job 也**只起 postgres，没起 redis 容器**。
>
> 改为进程内缓存，理由：
>
> 1. **与项目既有决定一致** —— 同一个项目、同类问题（跨请求的共享状态），
>    限流服务已经选了内存并写明了理由与重估条件（「API 扩到多实例」）；
> 2. **不越模块边界** —— 本轮是「B 端运营台」，不该顺手把 Redis 接进后端基础设施；
> 3. **不动 CI 拓扑** —— 不给 e2e job 增加一个必须起、必须能连上的新容器。
>
> **代价**：多实例部署时各实例各算各的（运营在 A 实例停用一个词，B 实例最长 TTL 秒后才生效）。
> 与限流服务同样的代价，同样可接受（当前是单实例部署）。
> **重估条件**：API 扩到多实例，或词库要跨实例实时一致。

**为什么必须有「主动失效」**：规格要求「停用后 SHALL 不再触发拦截」—— 停用是**立刻**要生效的。所以写路径（新增 / 停用 / 恢复）**主动清缓存**，不等 TTL。TTL 只是「主动失效通知丢了」的兜底，**不是**生效延迟的上限。

### D7: 看板 DAU 口径修正，成功率口径**不动**

**选择**：

- **DAU 要修**：`matchLog.groupBy({ by: ["userId"] })` 会把 `userId = null`（未登录用户）算成**一个人**。改成 `where: { userId: { not: null } }` + `distinct`。这是口径错误（凭空多一个人），不是显示问题。
- **成功率 / 降级率不用修**：`engine` 枚举只有 `AI` / `FALLBACK` 两个值，且 `logMatch()` 里 `engine: degraded ? "FALLBACK" : "AI"` 与 `degraded` **恒等** → `aiSuccess`（`engine = "AI"`）与 `aiDegraded`（`degraded = true`）**不重叠**，`total = aiSuccess + aiDegraded` 是对的。**别动它** —— 「看起来像重复计数」的地方实际不重复。

**看板的 5 个指标**（与 `trust-safety` T6 的场景一一对应）：当日有匹配行为的用户数 · 今日发布活动数 · AI 匹配成功率 · AI 降级率 · 待处理举报数。

**为什么不用 `startOfToday()` 的本地时区**：`startOfToday()` 用服务器本地时区，CI（UTC）与本地（UTC+8）差 8 小时 → 「今日」的边界在两个环境里不是一个意思。改成**显式按东八区**切日界，跨环境口径一致。

### D8: 前端页面 —— Server Component 取数 + Client Component 做操作

**选择**：列表页（看板 / 活动 / 用户 / 举报 / 敏感词）是 Server Component，服务端取数直接渲染；操作按钮（下架 / 封禁 / 纠偏 / 处理 / 新增 / 停用）是 Client Component，弹确认框、提交、成功后 `router.refresh()`。

**为什么不全 Client**：要额外的 loading 态与数据请求瀑布，首屏更慢。
**为什么不全 Server**：操作后只能整页刷新，体验差。

**错误处理**：

- Server Component 取数失败 → 渲染占位 + 顶部错误条（**不 throw**，页面不能白屏）
- Client Component 操作失败 → 就地错误提示，操作项状态回滚
- 不可逆操作（下架 / 封禁 / 停用）→ 确认弹窗 + 明确写清后果

**布局与滚动（实现期新增，规范优先于设计稿）**：
见 `harness/conventions/b-end-layout.md`。设计稿 B02 的顶栏是 `fixed` + 主区 `pt-16`
占位，登录稿外层可以被理解成「撑满一屏」—— 照抄会得到「fixed 顶栏 + 占位补丁」
和「小屏裁掉登录按钮」两种病。落地形态：

- 控制台：侧边栏 `fixed h-screen`；顶栏 **`sticky top-0 z-50`**（在 `pl-72` 的主列里
  随内容流动）；主内容区自然撑高，**页面级唯一滚动条**；
- 登录页：外层 **`min-h-screen`**（不是 `h-screen overflow-hidden`）；1080p 一屏放下
  （雷达区高度 `clamp(7rem,18vh,13rem)` 作弹性吸收）；小屏自然滚动兜底。

机械守卫：`scripts/check-b-end-layout.mjs` 接进 admin 的 lint（静态）+
e2e `b01`/`b02` 的行为断言（1080p 无滚动条 / 小屏 CTA 可触达 / 无嵌套滚动 / 吸顶）。

## Risks / Trade-offs

**[Risk] 给 C 端控制器加 `@Roles` 可能挡住未登录就能用的接口** → 只给 8 个已登录态的 C 端控制器加；`auth` / `geo` / `health` 不加；同时修 `RolesGuard` 让它认 `@Public()`，避免以后有人踩坑。Mitigation：`auth.controller.ts` 的登录用例 + e2e 回归。

**[Risk] 词库搬进 DB 后，若 DB 读失败就等于「运营配的词没生效」** → 读失败时**降级为只查静态表**（保底那层永远在），并记一条降级日志。Mitigation：静态词表不搬进表就是这个原因。

**[Risk] 进程内缓存在多实例下会失效** → 运营在 A 实例停用一个词，B 实例最长 TTL 秒后才生效。Mitigation：与限流服务同一取舍（当前单实例）；写操作主动清缓存，单实例下**立刻生效**。

**[Risk] 运营加错敏感词误伤正常发局** → 停用功能（D5）+ 分类字段 + 停用确认文案写明影响。Mitigation：停用是软禁用，可逆。

**[Risk] Redis 缓存与库不一致** → 写操作主动删键 + 60 秒 TTL 兜底。Mitigation：TTL 是上限，不是下限。

**[Trade-off] 令牌存 httpOnly cookie，没有服务端吊销** → 用户「登出」只是删 cookie，服务端令牌在有效期内仍可用。接受：JWT 有效期本身有限；真要即时吊销得引服务端 session（已在 D3 列为后续）。

**[Trade-off] C 端加 `@Roles` 要改 8 个控制器** → 一次性成本。换来的是「运营-only 账号进不了 C 端」这条规格真的成立。

## Migration Plan

**无数据库迁移** —— `users.roles`、`sensitive_words` 表与 `enabled` 字段都已存在。

**部署顺序**（后端先于前端，否则页面会打到一个还不存在的端点）：

1. 后端：`POST /auth/login/admin` + `RolesGuard` 认 `@Public()` + C 端控制器加 `@Roles`
2. 后端：敏感词库接库 + 缓存 + `PATCH /admin/sensitive-words/:id`
3. 后端：看板 DAU 口径 + 日界时区
4. `packages/shared` 加 `AdminLoginResponse` → **`pnpm codegen`**
5. 前端：B 端登录页 + 五个管理页面

**回滚**：后端每步都是独立改动，可单独 revert；前端是独立应用，切版本即可。敏感词库接库那步要特别注意 —— 回滚后 DB 里的词不再参与匹配（回到「只有静态表」的状态，等于回到当前行为，不会造成误拦）。

## Open Questions

（无 —— D1–D8 已把关键决策定死。）
