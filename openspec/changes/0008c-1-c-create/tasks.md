# Tasks

<!-- change-id: 0008c-1-c-create -->
<!-- 覆盖的需求编号：E5（团长联系方式 —— 手机号本体这一半）。
     另含三个技术债（roadmap ⑬ 手机号端到端断言 / ⑯ 空白标题 / ⑰ 封面图 key 归属）
     与一条规格清理（`enrollment` 里过时的「入场暗号」引用）。
     ⚠️ 排序：**契约 → 数据库 → 后端 → 前端**，每一组自带它的测试与文档。 -->

## 1. 共享契约（packages/shared）

- [x] 1.1 在 `contracts/common.ts` 导出 `PhoneSchema`（严格版 `/^1[3-9]\d{9}$/`），
      并把 `contracts/auth.ts` 里那条**内联**的正则改成引用它 ——
      验证：`packages/shared` 单测里加一条「`PhoneSchema` 与 `auth.ts` 的登录手机号校验结果一致」，且
      `contracts/user.ts` 与 `contracts/enrollment.ts` 的**宽松**版（紧急联系人 `min(6).max(20)`）**保持不变**
      —— 验证：`git diff` 显示这两个文件只改了 import 行
- [x] 1.2 在 `contracts/activity.ts` 的 `CreateActivitySchema` 加 `hostContactPhone`（选填、严格手机号），
      把 `latitude` / `longitude` 改为**可省略**，把 `ActivitySchema` 里这两项改为 `number | null` ——
      验证：`packages/shared` 单测断言「省略坐标能通过 `CreateActivitySchema` 校验」「填了非法手机号不通过」
- [x] 1.3 新增 `contracts/enrollment.ts` 的团长联系方式响应 schema
      （`{ phone: string | null }`）与 `contracts/trust.ts` 的 `CreateReportSchema`
      （`targetType` / `targetId` / `reason` 1–500）——
      验证：`packages/shared` 单测断言「原因为空不通过」「原因 501 字不通过」
- [x] 1.4 在 `packages/api-client/src/index.ts`（**手工维护**的文件）里补上
      `hostContact`（`/activities/{id}/host-contact`）与 `reports`（`/reports`）两个路径常量 ——
      验证：`paths` 里出现这两个条目，且**不跑 codegen 去「生成」`paths`**
      （那个文件是手工维护的，只有 `src/generated/**` 是生成物）
- [x] 1.5 跑 `pnpm codegen` 重新生成 `packages/api-client` ——
      ⚠️ **这一步必须放在第 3、4 组之后**：`openapi.json` 是从 **API 自己的 NestJS DTO**
      生成的（不是从 `packages/shared`），所以要等 `CreateActivityDto` 与举报 DTO
      改完（第 3.3、4.1 步）才有东西可生成。
      验证：`git diff openapi.json packages/api-client/src/generated` 的 diff 里出现
      `hostContactPhone` 与举报相关类型；**没跑过 codegen 就手改生成物 = 违规**

## 2. 数据库与迁移

- [x] 2.1 改 `apps/api/prisma/schema.prisma`：`activities` 加 `hostContactPhone`（可空、`VarChar(200)`、密文），
      `latitude` / `longitude` 改为可空 ——
      验证：`git diff` 显示列名映射为 snake_case（`host_contact_phone`）
- [x] 2.2 改 `Report` 模型：**拆掉 `targetId` 上那个指向 `activities` 的伪外键**
      （见 design.md D2 —— 实测插 USER 类型举报会违反外键），拆成两列各带自己的外键 ——
      验证：在跑着的库上执行 `INSERT ... target_type='USER'` **能成功**（此前必失败）
- [x] 2.3 新建 `CoverUpload` 模型（`coverKey` 唯一 + `userId` + `createdAt`）——
      验证：模型编译通过，且 `coverKey` 上有唯一索引
- [x] 2.4 **先停 API dev server**（否则 `prisma generate` 会被锁 DLL 报 EPERM，见 pitfalls 2026-11-22），
      再 `pnpm db:migrate` 生成迁移（**不手写 `ALTER TABLE`、不改已合并的迁移文件**），
      然后 `pnpm db:generate` 并重启 API ——
      验证：迁移文件在 `apps/api/prisma/migrations/` 下且 `git status` 只多出这一个目录；
      `docker exec cb-postgres psql -U citybuddy -d citybuddy -c "\d reports"` 显示外键已按预期拆开

## 3. 后端：团长联系方式（加密 → 存储 → 读取 → 降级）

- [x] 3.1 在 `apps/api/src/common/crypto/phone-crypto.ts` 里为团长联系方式**新增一组派生参数**
      （新 salt + 新 info，**一个字都不改**手机号与紧急联系人那两组），
      并导出加解密函数 —— 验证：`apps/api/test/phone-crypto.spec.ts` 加断言
      「团长联系方式的密文用手机号那组的密钥**解不开**」（域之间互相独立）
- [x] 3.2 在 `SecretCryptoService` 上加 `encryptHostContact` / `decryptHostContact` ——
      验证：单测断言「主密钥缺失时抛 `INTERNAL_ERROR` 而不是加密出一串乱码」
- [x] 3.3 改 `CreateActivityDto` 与 `CreateActivitySchema`：加 `hostContactPhone`（严格手机号校验），
      `latitude`/`longitude` 改为可省略 ——
      验证：`apps/api/test/` 单测断言「填了非法手机号 → 422 `VALIDATION_ERROR`」
      「不传坐标也能通过校验」
- [x] 3.4 改 `activity.repository.create` 写入密文（**写入前加密**，仓库层只见密文），
      改 `activity.service.create` 把手机号**排除在合规规则层之外**
      （⚠️ 见 design.md D4 —— `matchSensitiveWords` 里有手机号形态的规则，
      进去就会把每个合法号码当引流拒掉）——
      验证：单测断言「带合法手机号发局 → **发布成功**，不返回 `MODERATION_REJECTED`」
- [x] 3.5 改 `activity.service.create`：**标题 `trim()` 后判空**（技术债 ⑯）——
      验证：单测断言「标题为 `"   "` → 422 `VALIDATION_ERROR`，活动未创建」
- [x] 3.6 新增 `GET /activities/{id}/host-contact`：**只有该活动的未取消报名者能取到**，
      返回 `{ phone: string | null }`；未报名 → 403；解密失败 → **`phone: null` + 记 error 日志**，
      **不抛 500**（见 design.md D7）——
      验证：单测覆盖四条：已报名且团长填了 → 返回手机号；已报名但团长没填 → `null`；
      未报名 → 403；**解密失败 → `null` 且不抛错**
- [x] 3.7 补技术债 ⑬ 的端到端断言（`apps/api/test/`）：同一手机号两次登录命中**同一个账号**；
      库里的密文解密后 **== 原始手机号**；用错误密钥解密 → 抛错且上层降级为 `null` ——
      验证：三条断言全绿（这是本模块**第一个生产解密调用点**，断言必须在这里）

## 4. 后端：举报提交（C 端端点）

- [x] 4.1 新建 `apps/api/src/modules/report/` 模块（controller + service + DTO），
      端点 `POST /reports`（仅登录用户），校验举报对象**存在**、原因**非空** ——
      验证：单测断言「举报不存在的对象 → 404」「原因为空 → 422」「未登录 → 401」
- [x] 4.2 举报 `targetType='user'` 时，`targetId` 写进**用户外键那列**（不是活动那列），
      `targetType='activity'` 时写进活动那列 ——
      验证：单测断言「举报用户后，运营侧按用户查得到这条举报」
- [x] 4.3 举报记录 SHALL NOT 泄露举报人身份给其他用户（列表接口只对运营开放）——
      验证：单测断言「非运营角色拿不到举报列表」

## 5. 后端：封面图 key 归属（技术债 ⑰）

- [x] 5.1 签发上传地址时把 `(coverKey, userId)` 记进 `cover_uploads` ——
      ⚠️ **落在 `activity.service` 而不是 `storage.service`**：
      `storage.service` 的职责边界是「只做签地址与算地址，**不碰业务数据**」，
      往里塞数据库写入会破坏那条边界 → 由 activity 模块在拿到 `coverKey` 后登记。
      ⚠️ **登记失败不阻断签发** —— 拿不到上传地址比登记不上更糟
      （真出问题时会由 5.2 的校验挡住），但要记 error 日志。
      验证：单测断言「签发后 `recordCoverUpload(coverKey, userId)` 被调用」
- [x] 5.2 改 `activity.service.create`：带了 `coverKey` 时校验它**属于当前用户**，
      不属于 → 拒绝发布（不属主 key 或查无此 key）——
      验证：单测断言「用**别人**签发的 key 发局 → 422 `VALIDATION_ERROR`，活动未创建」

## 6. C 端：发局页

- [ ] 6.1 在 `apps/app/src/api/activity.ts` 补三个封装：`create`（发布）、
      `coverUploadUrl`（取直传地址）、`copywriting`（AI 帮写）——
      验证：`paths` 全部来自 `@citybuddy/api-client`，**不写裸路径**
- [ ] 6.2 新建 `apps/app/src/pages/create/index.vue`（设计稿 C04）：
      封面图上传（**直传对象存储**）、活动主题、分类、时间与时长、地点、集合特征、
      人数上限、费用模式、描述文案 —— 在 `pages.json` 注册路由 ——
      验证：页面能打开；`pages.json` 里出现该路由且 `navigationStyle: custom`
- [ ] 6.3 发局表单的**地点**：区划选择（复用 `GET /geo/districts` 的 `district-picker`）+ 详细地址文本，**不传坐标**、**不申请定位权限** ——
      验证：`manifest.json` 的权限**没有**新增定位项；提交请求体里没有经纬度
- [ ] 6.4 发局表单的**集合特征输入位**与**团长联系方式输入位**（后者选填、格式校验）——
      验证：填了集合特征 → 提交后活动详情里该字段有值；没填 → 为空
- [ ] 6.5 发局页的 **✨ AI 帮写**按钮：采用生成结果 / 换一换 / 重新润色；
      **AI 不可用时回显用户自己填的文案**并明确告知失败 ——
      验证：mock 掉 AI 不可用 → 页面保留用户输入并提示失败
- [ ] 6.6 发局失败时**逐个错误码给话术**（缺标题 / 标题空白 / 开始时间已过 / 人数超范围 /
      费用模式与金额不匹配 / 封面图 key 不合法 / 团长手机号格式不合法），
      且**失败与「没有数据」严格分开**（四态：加载 / 空 / 失败 / 成功）——
      验证：`utils/activity-view.ts` 里新增话术映射表，逐码单测
- [ ] 6.7 发布成功后跳转到该活动的详情页 ——
      验证：真 HTTP 抽验一次（⚠️ Windows 上 `curl -d` 会把中文弄坏 ——
      载荷写进文件再 `-d @file`，或用纯 ASCII）

## 7. C 端：报名成功页的联系方式展示 + 举报入口 + 底部导航

- [ ] 7.1 报名成功页与活动详情页：已报名时取 `GET /activities/{id}/host-contact` 并展示手机号；
      未提供或解不开 → 显示「当前无法通过平台联系团长」，**不编造、不显示微信号二维码**——
      验证：e2e 断言两种状态各自的文案
- [ ] 7.2 加 C 端举报入口（可举报活动或用户，原因必填），提交 `POST /reports` ——
      验证：e2e 断言「提交后返回受理」；原因为空 → 页面要求填写原因
- [ ] 7.3 底部导航：`app-tabbar.vue` 里**只放开 `create`**（`profile` 仍置灰 ——
      「我的」归 `0008c-2`），两个入口**不能一起放开** ——
      验证：点「发起」跳发局页；点「我的」仍提示尚未上线且**不跳转**

## 8. 验证

- [ ] 8.1 `pnpm lint && pnpm typecheck && pnpm test` 全绿 ——
      验证：贴真实输出（**未跑不许写「应该能过」**）
- [ ] 8.2 跑 e2e（**本地加 `--workers=1`**，这套用例共用开发码账号与数据库，
      并行跑会假失败）——
      验证：新增的发局与举报用例通过；`git diff --exit-code` 确认 seed 与 mock 的
      **时间是相对「现在」生成的**（写死的日期会过期，症状伪装成「mock 没生效」）
- [ ] 8.3 跑 `pnpm --filter @citybuddy/api smoke` ——
      验证：全绿（⚠️ **冒烟脚本也是测试的一种**，归档前的验证清单里不能漏它；
      `0006b` 那次「长期红着没人看见」就是这么漏的）
- [ ] 8.4 `openspec validate --all --strict` 全绿 ——
      验证：贴真实输出

## 9. 文档

- [ ] 9.1 更新 `docs/api/README.md`：新增路由（发局相关 + `GET /activities/{id}/host-contact` +
      `POST /reports`），并把团长手机号补进**「明文出口」表**（现在是第三处）——
      验证：表里每一处明文出口都能在代码里指出对应的解密点
- [ ] 9.2 更新 `docs/architecture/system-context.md`、`packages/shared/README.md`、
      `apps/api/README.md`、`apps/app/README.md` ——
      验证：每个改动过的配置/接口在文档里都有对应描述
- [ ] 9.3 更新 `docs/plan/roadmap.md`：技术债 ⑬ / ⑯ / ⑰ 标为已做，
      `0008c-1` 行补上实际交付内容 ——
      验证：roadmap 里不再有「触发条件：0008c-1 开工」这种已过期的表述
- [ ] 9.4 在 `docs/notes/pitfalls.md` 记本轮踩的坑（**当场记**）——
      验证：每条都写清「现象 / 原因 / 如何定位 / 如何修复」四段
- [ ] 9.5 更新 `docs/handoff/README.md` 索引并写收尾交接单 ——
      验证：索引里有一行指向新交接单

## Workflow follow-up

- 归档前确认所有 task 已勾选，且 spec 增量已合入 `openspec/specs/`（含新建 `c-end-create`）。
- 跑 `openspec validate --all --strict` 后 `/opsx:archive 0008c-1-c-create`。
- 演示前清一次 e2e 与冒烟造下的脏数据（真正的清理条件是
  `nickname like '用户%' or nickname like '冒烟%'`）。
- 下一个模块：`0008c-2-c-profile`（个人中心 + 评价提交 UI + 导出报名表 CSV）。
