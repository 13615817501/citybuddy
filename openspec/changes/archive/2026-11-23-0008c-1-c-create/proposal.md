# Proposal

<!-- change-id: 0008c-1-c-create -->

## Why

C 端现在**只能逛、只能报名，不能发局** —— `apps/app/src/pages.json` 里五个路由全是「看别人」，
唯一的发局入口是底部导航那个**永远置灰**的「发起」（`components/app-tabbar.vue:63`），
点它只会弹一句「发局功能即将上线」。PRD §3 第 6 步「发起活动 → 填写基础信息 → 发布」
是演示链路的一半，缺了它，「我能组个局」这个产品的最小叙事就立不住。

同时，**上一轮 `0006b` 拆下来的尾巴还挂在规格上没人接**：

1. **团长联系方式本体没做** —— `0006b` 只把「形态 = 团长自填手机号」写进了规格
   （`openspec/specs/enrollment/spec.md:143`），**字段、加密落库、展示、举报入口全都没有**；
   而 `enrollment` 的规格里已经写着「仅向已报名该活动的报名者展示」「未报名者请求查看时拒绝」——
   **规格描述了一个不存在的行为**。
2. **C 端举报入口没有** —— `admin` 侧有 `GET /admin/reports` 与 `POST /admin/reports/:id/resolve`，
   **但没有任何 C 端提交举报的端点**，而 `enrollment` 规格要求「联系方式被滥用 → 举报受理 → 可封禁」。
3. **发局表单的集合特征输入位没有** —— `0006b` 只做了「列 + 契约 + API 接受 + seed」，
   团长在 C 端**没有地方填它**，那列永远是 `null`。
4. **`enrollment` 规格里有一句过时引用** —— 「名单 SHALL NOT 包含…入场暗号」
   （`enrollment/spec.md:245` 与场景 `260–264`），暗号机制已被 `0006b` 整套删除，
   这句话现在指向一个不存在的东西。

⚠️ **本轮只做 `0008c` 的一半。** 原 roadmap 第 59 行估 1.5 人日，但那是在 `0006b` 拆出四件事之前估的；
实际工作量 ≈ 3.5–4 人日，超了 roadmap 自己定的「模块 ≤ 2.5 天」上限 → **拆成 `0008c-1`（本轮）与
`0008c-2`（个人中心 / 评价提交 / 导出报名表）**，两轮各自可独立演示、独立归档。

## What Changes

### 本轮交付（C 端发局页 + 联系方式本体）

1. **C 端发局页**（设计稿 C04）：封面图（对象存储直传）、活动主题、分类、时间与时长、
   地点（选区 + 详细地址）、人数上限、费用模式、描述文案，以及 **✨ AI 帮写**按钮。
2. **发局表单的集合特征输入位**（`meetingFeature`）—— 后端已全做好，本轮只补前端输入与提交。
3. **团长自填手机号（联系方式本体）**：
   - `activities` 新增一列存**密文**（团长在发局表单里自填，**选填**）；
   - **独立的密钥派生域**（新的 HKDF salt + info），**不复用也不修改**手机号那组参数
     —— 改了那组，库里所有 `users.phone` 密文都解不开（`phone-crypto.ts` 文件头明写）；
   - **仅该活动的报名者可见** —— 走**独立端点**，未报名者请求 → 拒绝（403）；
   - **解密失败降级** —— 密钥轮换后旧密文解不开，**不能让接口 500**，
     降级为「当前无法通过平台联系团长」，SHALL NOT 编造联系方式。
4. **C 端举报提交入口**（`POST /reports` + C 端入口）：举报对象可以是**活动**或**用户**
   （团长联系方式被滥用 → 举报团长 → 运营封禁）。举报原因必填。
5. **清理 `enrollment` 里过时的「入场暗号」引用** —— 用 `REMOVED` + `ADDED`
   （OpenSpec 的 MODIFIED **不允许丢场景**，改不动）。
6. **顺手清三个技术债**（roadmap ⑬ / ⑯ / ⑰，触发条件都是「0008c 开工」）：
   - ⑬ **手机号加密链路的端到端断言**（同一手机号两次登录命中同一账号 / 解出密文 == 原始手机号）
     - **解密失败的降级设计**；
   - ⑯ **空白标题**（`title.trim()` 后判空，否则 `"   "` 能当有效标题发布出去）；
   - ⑰ **封面图 key 的归属校验**（记上传人与 key 的绑定，发局时校验，
     否则能把别人已上传的 key 挂到自己的活动上）。

### BREAKING

- **共享契约** `CreateActivitySchema` 的 `latitude` / `longitude` 由**必填改为可省略**，
  `ActivitySchema` 里两者的类型由 `number` 改为 `number | null`；
  `activities` 表对应两列改为可空 → **需要新迁移**。
  **为什么**：PRD §4.1 定本期地理粒度只到**行政区划**、**不提供公里级距离**；
  而实测**没有任何查询读这两个坐标**（检索走 BM25 + 区划/地址文本匹配）→
  现在要求前端必填坐标，等于逼前端编数据。C 端改为「选区 + 详细地址文本」。
  **兼容期**：C 端与契约、api-client 同一仓同一版本发布，同一次改动内一起改，无外部 API 消费者。
- **共享契约** 新增 `hostContactPhone`（发局请求里的选填字段）与 `CreateReportSchema`；
  `packages/api-client` 随 `pnpm codegen` 重新生成。

### 不在本轮（Out of Scope）

- **C 端个人中心页**（设计稿 C06）、**评价提交 UI**、**导出报名表 CSV** → 全部归 `0008c-2`。
  ⚠️ 导出报名表的产品决策已拍板（后端生成 CSV 下载链接），但**规格里目前没有这条需求**，
  要先补一条 requirement —— 那是 `0008c-2` 的第一件事。
- **B 端举报处理页 / 封禁页** → 归 `0007`（`admin` 侧的举报列表与封禁接口**已有**，
  缺的是界面）。
- **小程序端分享卡片**（`onShareAppMessage`）→ 归 `0009a`/`0009b`（小程序端至今**没真机跑过**）。
- **距离展示**（任何形式的「距你 X km」）→ 本期不做（PRD §4.1 已定）。
- **集合特征也做成「仅报名者可见」** → 不做。集合特征不是 PII，它更像集合地点（本来就公开）；
  `0006b` 的 design.md D3 已论证过这个取舍。
- **AI 服务不动** —— 集合特征与手机号都只过本地规则层，不改 AI 契约与 prompt。

## Capabilities

### New Capabilities

- `c-end-create`: C 端发局页（设计稿 C04）的可观察行为 —— 表单字段、必填校验、
  发布成功与失败、集合特征与团长联系方式的输入、团长联系方式的可见性边界与举报入口。

### Modified Capabilities

- `activity-publishing`: **新增**一条「发局可填写团长联系方式」（选填、格式校验、
  密文落库、**不进合规规则层**）；**改写**「校验发局必填信息」（空白标题视为缺失）。
- `enrollment`: **改写**「报名成功后展示团长联系方式」（从阶段中立条件式变成**真实实现**
  的可见性边界 + 解密失败降级）；**清理**「能按活动查看报名人名单」里的过时暗号引用
  （`REMOVED` + `ADDED` —— MODIFIED 不允许丢场景）。
- `c-end-activity-detail`: **改写**「报名成功页的团长联系方式展示口径」
  （团长填了就展示手机号、没填或解不开就说明无法联系、不编造）。
- `trust-safety`: **新增**一条「用户可提交举报」（C 端提交端点，
  举报对象为活动或用户、原因必填、受理后可被运营封禁）。

## Impact

- **契约**：`packages/shared/src/contracts/activity.ts`（+团长联系方式字段、坐标可空、
  导出统一的 `PhoneSchema`）、`contracts/enrollment.ts`、`contracts/trust.ts`（+`CreateReportSchema`）；
  `packages/api-client` 重新生成（`pnpm codegen`）。
- **数据库**：`apps/api/prisma/schema.prisma` —— `activities` 加一列（团长联系方式密文）、
  `latitude`/`longitude` 改可空、`reports` 去掉 `target_id` 的**伪外键**（见 design.md D2）；
  `cover_uploads` 记录封面图 key 的归属 → **需要新迁移**（`pnpm db:migrate`，不手写 `ALTER TABLE`）。
- **后端**：`apps/api` 的 activity（DTO / 仓库 / 服务 / 路由）、enrollment（团长联系方式读取）、
  **新增 report 模块**（C 端提交举报）、storage（key 归属登记）、common/crypto（新的密钥派生域）。
- **C 端**：`apps/app` 新增发局页与举报入口；`api/activity.ts` 补发布/封面/AI 帮写封装；
  `pages.json` 注册新路由；底部导航「发起」入口**从置灰改为可用**。
- **文档**：`docs/api/README.md`（新增路由 + **「明文出口」表要补第三处**）、
  `docs/architecture/system-context.md`、`packages/shared/README.md`、`apps/api/README.md`、
  `apps/app/README.md`、`docs/notes/pitfalls.md`（新坑）、`docs/plan/roadmap.md`。
- **测试**：`packages/shared` 与 `apps/api` 单测（含手机号端到端断言与解密降级）、
  smoke 脚本、`tests/e2e/` 新增发局与举报用例。
- **依赖**：无新增依赖；`apps/ai-service` 不动。
