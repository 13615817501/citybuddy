# Design

<!-- change-id: 0008c-1-c-create -->

## Context

见 `proposal.md` 的 Why —— 本轮做的是 **C 端发局页 + 团长联系方式本体 + C 端举报入口**，
外加 `0006b` 拆下来的过时暗号引用清理与三个技术债。

下面是**动手前必须先知道的现状**（都实测过，不是推断）：

| 现状                                                                     | 位置                                                        | 对本轮的影响                                                                |
| ------------------------------------------------------------------------ | ----------------------------------------------------------- | --------------------------------------------------------------------------- |
| `activities.meeting_feature` **已存在**（列 + 契约 + DTO + 合规 + seed） | `schema.prisma:177`、`activity.dto.ts:172`                  | 本轮**只补 C 端输入位**，后端一行不用重做                                   |
| `decryptPhone` 在 `apps/api/src` 里**零调用点**                          | `phone-crypto.ts:157`                                       | 本轮是**第一次生产解密调用点** → 解密失败路径是**全新**的，没有现成降级可抄 |
| 解密失败**没有任何地方 catch**                                           | `emergency-contact.service.ts:135` 裸抛 → 全局 filter → 500 | 必须新写降级，否则密钥轮换 = 报名成功页 500                                 |
| `POST /reports` **不存在**，但 `POST /admin/reports/:id/resolve` 有      | `admin.controller.ts:97`                                    | C 端举报是**新建端点**，不是「接上已有的」                                  |
| `reports.target_id` 上挂着**指向 `activities` 的伪外键**                 | `schema.prisma:374`                                         | ⚠️ 见 **D2** —— 这是个真 bug，会让「举报用户」直接插不进去                  |
| `CreateActivitySchema` 的 `latitude`/`longitude` **必填**                | `contracts/activity.ts:243`                                 | 但 C 端**没有任何拿坐标的手段** → 见 **D3**                                 |
| `matchSensitiveWords` 里**有手机号形态的规则**                           | `sensitive-words.ts:71`                                     | ⚠️ 团长手机号**绝不能**进规则层 → 见 **D4**                                 |
| `coverKey` 只验**格式**不验**归属**                                      | `activity.service.ts:285`                                   | 技术债 ⑰ → 见 **D5**                                                        |
| `packages/shared` 里的手机号正则**内联且未导出**                         | `contracts/auth.ts:29`                                      | 不能再复制第四份 → 见 **D6**                                                |

## Goals / Non-Goals

**Goals:**

- 团长联系方式**只对已报名者可见**，且**解密失败不炸**。
- 举报能提交到**用户**（团长）这个对象上 —— 这是 `enrollment` 规格
  「联系方式被滥用 → 举报受理 → 可封禁」能成立的前提。
- 发局页的输入位与后端契约**一一对应**，不出现「页面能填、后端不认」的字段。
- 三个技术债（⑬ / ⑯ / ⑰）在**同一个模块**里清掉 —— 它们的触发条件都是「0008c 开工」。

**Non-Goals（设计层面的边界，不是范围清单）：**

- **不做距离**。不引入地理编码、不引入「距你 X km」、不给区划字典补坐标。
- **不做「团长联系方式 = 账号手机号」**。团长联系方式是**每个活动各填各的**
  （见 D1），不是账号上那一个。
- **不做「解密失败就 500 好让人知道出问题了」**。用户侧要的是「联系不上团长」，
  不是「服务异常」；可观测性靠日志，不靠给用户报错。

## Decisions

### D1. 团长联系方式挂在**活动**上，不挂在**用户**上

**选：`activities` 加一列 `host_contact_phone`（密文，可空）。**

`0006b` 的 design.md R5 留了个尾巴：「需要 `activities.host_contact_phone` 或
`users.contact_phone`（TBD by `0008c` design）」。本轮定前者。

**理由：**

1. **规格说的是「该活动的团长联系方式」**。`enrollment:143` 写的是
   「展示**该活动**的团长联系方式」—— 同一个团长在不同活动里可以给不同的号码
   （比如 A 局给真号、B 局给另一个），挂活动上才表达得了。
2. **可见性边界是按活动划的**。「仅该活动的报名者可见」这句话本身就说明
   它是**活动级**的资源 —— 挂在用户上会让「可见性随活动走」变成一个额外规则。
3. **规格的形态是「团长自填」**（发局时填），不是「账号手机号」——
   `0006b` 拍板的是形态，不是「用账号上已有的那个号码」。

**备选：`users.contact_phone`（账号级）。** 更省事（团长填一次到处用），
但会带来两个新问题：① 改一次号码会**追溯影响所有历史活动**的可见内容；
② 账号手机号是**登录凭证相关**的字段（`users.phone` 有唯一摘要索引、有查重逻辑），
把「对外展示的联系号码」和「登录用的号码」混成一个字段是危险的语义耦合。
→ 不选。

**代价**：同一个团长发 10 个局要填 10 次号码。
**缓解**：C 端发局页可以在输入框上方显示「上次填写的号码」（只从本地缓存取，
**不回传**给后端）—— 但这一条**不在本轮实现**，留作体验优化。

### D2. `reports.target_id` 的伪外键要拆掉 —— 否则「举报用户」插不进去

**现状（实测，不是推断）**：`Report` 模型只有一个 `targetId`，但它上面挂着
**指向 `activities` 的外键**：

```prisma
targetId   String           @map("target_id") @db.Uuid
activity   Activity?        @relation("ReportActivity", fields: [targetId], references: [id], onDelete: Cascade)
```

数据库里对应的约束是真的（实测 `pg_constraint`）：

```
reports_target_id_fkey  FOREIGN KEY (target_id) REFERENCES activities(id) ON UPDATE CASCADE ON DELETE CASCADE
```

**实测后果**（在跑着的库上真插了一行 USER 类型的举报）：

```
ERROR:  insert or update on table "reports" violates foreign key constraint "reports_target_id_fkey"
DETAIL:  Key (target_id)=(...) is not present in table "activities".
```

**为什么这个 bug 一直没被发现**：`admin` 侧只有「列举报」与「处理举报」，
**从来没有创建举报的代码路径** —— 这个模型从 `0001` 建到现在，
`reports` 表**一行都没有**（实测 `SELECT` 返回 0 行）。没人插过，就没人撞上。

**而本轮正好要撞上**：`enrollment` 规格要求「联系方式被滥用 → 举报受理 → 可封禁」，
被封禁的对象是**用户**（团长）→ 举报的 `targetType` 必须是 `user`，
`targetId` 是**用户 id** → **必然违反那个外键**。

**选：把「指向活动」与「指向用户」拆成两列，各自带自己的外键。**

```prisma
targetType   ReportTargetType
targetId     String           @map("target_id") @db.Uuid   // 不再挂外键
targetUserId String?          @map("target_user_id") @db.Uuid
```

或者更干净的等价做法：**保留 `targetId` 不挂外键，另加一个可空的
`target_activity_id` 指向 `activities`**。选哪个取决于要不要保留
「活动被删 → 举报跟着删」这个级联 —— 我倾向**保留级联**
（活动没了，挂在它身上的举报也没意义），所以用「两列各带外键」。

⚠️ **这一条必须走一次迁移**（`ALTER TABLE` 走 Prisma，不手写）。
⚠️ **迁移前要先停 API**（`prisma generate` 会被跑着的 dev server 锁 DLL → EPERM，
见 `docs/notes/pitfalls.md` 2026-11-22 那条）。

**备选：不动 schema，让 `targetId` 在 `targetType=USER` 时存活动 id。**
不选 —— 语义完全错乱（`target_type` 说 user，`target_id` 指活动），
将来运营看举报列表时无法判断被举报的是谁。

**备选：`targetId` 完全不挂外键，靠应用层校验对象存在。**
可行且更省事，但会丢掉「活动被删 → 举报级联删」，
也会让库里出现指向不存在对象的孤儿举报。**不选** —— 举报是风控台账，
孤儿记录会让运营看不懂。

### D3. 发局坐标改成**可省略**，C 端只收「选区 + 详细地址」

**现状**：`CreateActivitySchema` 的 `latitude`/`longitude` 是**必填 number**
（`contracts/activity.ts:243`），`CreateActivityDto` 上有 `@IsLatitude()` /
`@IsLongitude()` 校验（**不是** `.optional()`）。

**但 C 端没有任何拿坐标的手段**：`apps/app/src/manifest.json` 里
`permissions` 是空的、`requiredPrivateInfos` 没有 —— 调 `uni.getLocation`
在小程序端要用户逐次授权 + 隐私声明，而小程序类目是「工具-预约/报名」。

**更要紧的是：这两个坐标**当前**没有任何查询读它们**。实测 grep 全仓：
`latitude`/`longitude` 只出现在
① `activity.repository.ts` 的 **写入**、② `activity.service.ts` 的**回填 DTO**、
③ 契约定义。检索走的是 BM25 + 区划/地址**文本**匹配
（`retrieval/match-reasons.ts` 比的是 `district` 与 `address` 字符串），
`discovery` 的 DTO 里有经纬度字段但**没被任何 SQL 用**。

**选：`latitude`/`longitude` 在发局请求里改为可省略，数据库两列改可空，
C 端只收「区划 + 详细地址文本」。**

**理由：**

1. **PRD §4.1 已经定了本期粒度**：「同城按行政区划定义 —— 城市必选、区域可选」
   与「**本期不提供公里级距离**」。要求精确坐标与这个决策**直接冲突**。
2. **不要求就没编造**。硬要一个坐标，C 端只能瞎填一个（或者让用户授权定位，
   演示时卡在权限弹窗）。**「前端编数字」是这个项目反复踩过的坑**
   （`0008a-2` 的「别照抄设计稿补契约里没有的维度」）。
3. **改动面最小**：`latitude`/`longitude` 改可空 = 一次迁移；
   而「给 16 个区各补一组中心坐标」是往**事实源字典**里塞 19 组近似值 ——
   那些坐标不被任何查询使用，**填了也是装饰**，却让字典看起来像是权威的。

**备选 A：给区划字典补中心坐标。** 保住了契约与 DB 的必填，
但要往 `districts.ts` 里填 19 组「看起来很权威、实际没人用」的坐标 ——
**事实源里放装饰性数据是污染**。不选。

**备选 B：接 `uni.getLocation`。** 能拿到真坐标，但要改 manifest 加权限、
处理用户拒绝、演示时要过授权弹窗，而拿到的坐标**当前没有任何查询会读**。
为了一个没人用的字段付出这些代价，不划算。不选。

**⚠️ 这是本轮的破坏性契约变更**：`ActivitySchema` 里两者的类型从 `number`
变成 `number | null`。C 端与 admin 都不读它们（grep 过），实际影响面为零，
但要在 `Impact` 里标明。

### D4. 团长手机号**不进合规规则层**，走自己的字段与校验

**现状（实测）**：`sensitive-words.ts:71` 有一条规则
`/(?<!\d)1[3-9]\d{9}(?!\d)`，标签是「手机号」。
`activity.service.ts:321-335` 对 `venueNotes` / `equipmentNotes` /
`meetingFeature` 三个字段跑 `matchSensitiveWords`，命中即 `MODERATION_REJECTED`。

**⚠️ 如果把团长手机号也塞进那三个字段里，**每个合法手机号都会被当成
「引流内容」拒掉** —— 团长根本发不出带手机号的局。

**选：团长手机号是**独立字段 + 独立格式校验**（`/^1[3-9]\d{9}$/`），
不走 `matchSensitiveWords`。**

**理由**：那三个字段是**要展示给其他用户看的自由文本**，
规则层拦的是「在文本里夹带站外联系方式」；
而团长手机号**本身就是平台批准的联系方式形态**（产品 2026-11-22 拍板）——
它不是「藏在文本里的」，而是「作为联系方式字段给的」。
两者形态不同，规则也不同。

**⚠️ 唯一要小心的地方**：团长手机号会**被展示给其他用户**（该活动的报名者），
所以它仍然是 PII → **必须加密落库**（D1 的列存密文），
展示时按报名关系鉴权（D7）。

### D5. 封面图 key 的归属校验：`cover_uploads` 记录上传人

**现状**：`create()` 只验 key 的**格式**（`isCoverKey`，正则匹配
`activities/{yyyy}/{mm}/{uuid}.{ext}`），**不验「这个 key 是不是本次用户自己上传的」**
→ 可以把别人已上传的 key 挂到自己的活动上。

**选：新增一张 `cover_uploads` 表，记录 `(cover_key, user_id, created_at)`；
`create()` 校验该 key 存在且属于当前用户。**

**理由**：

1. **key 本身带不出归属**。现在的格式里只有 `activities/{年月}/{uuid}`，
   uuid 是随机的，**看不出是谁传的**。要判断归属，**必须另存一份映射**。
2. **不改变 key 的格式**。key 是**存库的字段**（`activities.cover_key`），
   改了格式 → 已有活动的 `cover_key` 全废、对象存储里的旧对象也成了孤儿。
   改格式的代价远大于加一张表。
3. **表很小、生命周期短**。key 签发后要么被用掉、要么作废（过期）。
   可以定期清理（比如保留 7 天）。

**备选 A：把用户 id 编进 key**（`activities/{userId}/{uuid}.{ext}`）。
省一张表，但**改了 key 格式** → 已有数据与对象全废；而且 key 会出现在
公开的 `coverUrl` 里（`coverUrlOf` 直接拼）→ **把用户 id 暴露在公开 URL 上**，
不好。不选。

**备选 B：用带签名的 key 前缀**（key 里带 HMAC）。
同样要改格式、同样要额外的验签逻辑，收益不比 A 多。不选。

**迁移**：新建一张表 + 给 `cover_uploads` 的 `cover_key` 建唯一索引。

### D6. 手机号格式校验导出**唯一一份** `PhoneSchema`

**现状**：`packages/shared/src/contracts/auth.ts:29` 有一条**内联且未导出**的正则
`/^1[3-9]\d{9}$/`；`contracts/user.ts:104` 与 `contracts/enrollment.ts:51`
是**故意宽松**的 `min(6).max(20)`（紧急联系人电话不强制是大陆手机号）；
`apps/api/src/modules/moderation/sensitive-words.ts:71` 是**检测**用的
宽松正则（要能命中「微信号 abc123」这类夹带形态）。

**选：在 `packages/shared/src/contracts/common.ts` 导出 `PhoneSchema`
（严格版，`/^1[3-9]\d{9}$/`），团长手机号用它；`auth.ts` 里那条内联正则
改成引用它。**

**理由**：现在是**三份**不同语义的校验（严格 / 宽松 / 检测），
再加一份就是第四份。严格版必须**只有一处** ——
否则「发局页校验过了、后端 DTO 校验不过」这种不一致会以最难查的形式出现
（`0006b` 的「别把手机号那组的 salt 与 info 一个字都不能改」是同一类教训：
**同一件事的判定标准必须只有一处**）。

**⚠️ 紧急联系人那两个宽松的 `min(6).max(20)` 不许改成严格版** ——
那是**不同的产品决定**（紧急联系人可以填座机 / 境外号码）。

### D7. 团长联系方式的读取：**独立端点 + 已报名才可见**

**选：新增 `GET /activities/{id}/host-contact`，**
返回 `{ phone: string | null }`；**未报名者返回 403**。

**理由**：

1. **不能放进 `ActivityDto`** —— `GET /activities/{id}` 对**所有登录用户**开放，
   放进详情就等于把手机号发给未报名者，**直接违反** `enrollment:147`
   「仅向已报名该活动的报名者展示」。这是**安全边界**，不是显示偏好。
2. **独立端点让「可见性」变成一条服务端规则**，而不是靠前端「只在报名后请求」。
   `0006b` 的 design.md L94 早就预留了这个形状
   （「`GET /activities/{id}/host-contact` 之类」）。
3. **报名成功页也能用同一个端点** —— 报名成功后已经建立了报名关系，
   立刻取得到联系方式，**不需要第二个「报名响应里带手机号」的形状**。

**⚠️ 报名关系要算「已取消」吗？** 不算 —— 已取消报名的人**不该**继续看到联系方式
（他可能已经不去、也可能跟团长有过节）。所以查报名时要过滤掉 `CANCELLED`。

**解密失败的降级（技术债 ⑬ 的另一半）**：解密抛错 → **catch 住** →
返回 `{ phone: null }` + **记一条 error 日志** → 前端按「未提供」渲染。
**绝不让它冒泡成 500**（密钥轮换后旧密文解不开，那是**运维事件**，
不是用户事件）。现有的 `emergency-contact.service.ts` 就是**裸抛**的 ——
本轮**不复刻**那个模式。

### D8. 端到端断言与技术债 ⑬ 的落点

**选：手机号加密链路的端到端断言写在 `apps/api/test/` 里**（不是 e2e），
断言三条：

1. 同一手机号两次登录 → 命中**同一个账号**（不建第二个）。
2. 从库里读出密文 → 解密 → **等于原始手机号**。
3. 用**错误的密钥**解密 → 抛错；上层按 D7 的路径**降级为 `phone: null`**，
   **不是 500**。

**理由**：这三条断言验的是**加密链路**，不是端到端用户旅程 ——
放单测里跑得快、失败好定位。e2e 那一层留给「发局 → 报名 → 看到手机号 →
举报团长」这条**用户旅程**。

## Risks / Trade-offs

**[团长手机号进规则层 → 每个合法号码被当引流拒掉]** → D4 明确它走独立字段与独立校验；
单测里加一条「合法手机号能发布成功」的断言守着。

**[`targetId` 拆列 → 迁移写错]** → 只走 Prisma 迁移（不手写 `ALTER TABLE`）；
迁移前**先停 API**（DLL 锁）；迁移后跑一次「举报用户」的真 HTTP 抽验
（⚠️ 用 ASCII 载荷或写进文件再 `-d @file` —— Windows 上 `curl -d` 会把中文弄坏，
见 pitfalls 2026-11-22 那条）。

**[坐标改可空 → 检索链路悄悄变了]** → 检索**本来就不读坐标**（D3 实测），
本轮改的是**写入侧的可选性**，不改任何查询 → 检索结果不变。
但**要有断言**：发局时不传坐标仍能发布、详情里坐标为 `null`。

**[解密失败降级 → 静默失效]** → 「联系不上团长」对用户是合理的降级，
但对运维是**信号** → catch 里必须 `logger.error` 记一条（含活动 id，不含手机号）。
「静默失效」是这个项目反复吃亏的地方（`0003` 的契约错配）。

**[发局页是个大表单 → 状态多]** → 四态分离（加载 / 空 / 失败 / 成功）沿用
`0008b` 的 `deriveResultState` 口径；失败与「没有数据」严格分开
（`0008b` 踩过「把失败显示成没有数据」）。

**[`cover_uploads` 表会积累垃圾行]** → 记录签发时间，超过有效期（如 7 天）的行
可定期清理；本轮**不做定时任务**（与项目「状态流转不靠定时任务」的既有取舍一致），
清理归 `0009a` 或后续。

**[C 端发局页要新建路由 → 底部导航的「发起」入口从置灰变可用]** →
`app-tabbar.vue` 里 `create` 与 `profile` 两个入口**原本都是 `disabled: true`**；
本轮只放开 **`create`**（「我的」归 `0008c-2`）。
⚠️ **别两个一起放开** —— 两个都放开但只有一个有页面 → 点「我的」跳到空白页。

## Migration Plan

1. **改 Prisma schema**（`activities` 加 `host_contact_phone`、`latitude`/`longitude` 改可空、
   `reports` 拆列、新建 `cover_uploads`）→ **停 API** → `pnpm db:migrate` → `pnpm db:generate` → 重启 API。
2. **改契约**（`packages/shared`）→ `pnpm codegen` → 前后端一起改。
3. **回滚策略**：迁移是**纯加列 + 放宽约束**，回滚 = 删列 + 恢复约束；
   但**已经写入的团长手机号密文会随列一起消失** → 回滚前先确认没有依赖它的活动在展示。
4. **部署顺序**：契约与 api-client 一起发（同仓同版本，无外部消费者）→ 无兼容期问题。
