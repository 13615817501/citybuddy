# 0008b-c-detail-and-plaza 开工交接（2026-11-18）

> **写法约定**（与 [`harness/conventions/session-handoff.md`](../../harness/conventions/session-handoff.md) 一致）：
> 正文 **800–1200 字**（中文 + 英文词计），**上限 1500**；超了先删「易错点」与「环境坑」，
> **「别改回去」永远保留**。验证结果压成一行。已写进 `design.md` / `pitfalls.md` 的内容只写「见 xxx」，不重抄。

**状态**：分支 `feat/0008b-c-detail-and-plaza`，**从 `main` 切出**（工作区干净，未推送）。
上一个模块 `0008a-2-c-discovery` **已实现、已自测、已归档、已合并进 `main` 并推送**（`main` @ `7b36dd2`）。
**本模块尚未开工** —— 连 proposal 都还没写（`openspec/changes/` 下还没有 `0008b`）。
**下一步第一件事**：读两个设计稿 → `/opsx:propose 0008b-c-detail-and-plaza` 出四件产物
→ **先给用户确认再写代码**。

## 1. 执行顺序

1. 读 `docs/plan/roadmap.md` 模块总表**第 10 行**（验收信号）与两个设计稿：
   `docs/design/screens/c-end/05-activity-detail.html`（C05 详情页）、
   `docs/design/screens/c-end/02-plaza.html`（C02 广场页）。
2. 查契约（**都现成，本模块大概率不用动后端**）：
   `GET /activities/{id}`（详情，0005a）· `GET /activities`（广场列表，0005a）·
   `POST /enrollments/activities/{id}`（报名，0006a）· `GET /enrollments/activities/{id}`（同行名单）。
3. `/opsx:propose` → **先给用户确认** → 实现 → 单测与 e2e。
4. 归档前自测 → `openspec validate --all && /opsx:archive 0008b-c-detail-and-plaza`。

## 2. 6 条别改回去（对 0008b 仍然生效，标清是踩过还是预防）

1. **别照抄设计稿补契约里没有的维度**（**踩过，0008a-2**）：C05 画了
   「距你 **1.5km**」「履约到场率 **100%**」「**18 次**成功成局」「评分 **4.9**」，
   C02 画了「履约信用 **98**」—— 而 `ActivityDto` 只有 `hostCreditScore` /
   `hostRatingAverage` / `hostRatingCount`，**没有距离、没有履约率、没有成局次数**。
   → 一律**不显示**（先例见 `0008a-2` 的 design.md D2）。
2. **别按类目反推细分标签**（**踩过，两次**）：`0008a-1` 回显摊开、`0008a-2` 初始检索词摊开。
3. **别把失败显示成「没有数据」**（**踩过**）：详情页要处理「活动已下架 / 已取消 / 已结束」。
   ⚠️ **后端的 `GET /activities/{id}` 不按状态过滤**（repository 的 `findById` 直接查），
   所以**详情页必须自己判断**；而广场列表**已经过滤了**
   （`status IN (OPEN, FULL)` + `endsAt > now`）—— 广场**不用**再过滤一遍。
4. **别让报名静默失败**（**预防，未踩但易踩**）：报名接口有 **9 个错误码**
   （`ENROLLMENT_CLOSED` / `ACTIVITY_CANCELLED` / `ACTIVITY_OFFLINE` / `ACTIVITY_FULL` /
   `ENROLLMENT_DUPLICATED` / `AGREEMENT_REQUIRED` / `EMERGENCY_CONTACT_REQUIRED` / …），
   **每个都要有独立话术**，不能统一报「报名失败」。
5. **别用服务端回显覆盖用户刚做的选择**（**踩过**）：报名表单里用户填的紧急联系人，
   不要被异步返回的账号资料覆盖。
6. **别让「即将上线」的入口静默无反应**（**踩过，0008a-2**）：指向未上线页面的入口
   （比如报名成功后展示团长联系方式 —— 那是 `0006b`，W4）→ 点了**明确提示**。

## 3. 易错点（只留最容易踩的 3 条）

- **紧急联系人可省略、但「都没省且没存过」才拒绝** —— 报名表单要判断
  「账号上有没有已保存的紧急联系人」，有就别逼用户重填。
- **免责协议必勾**（`agreementAccepted`）→ 不勾会被 `AGREEMENT_REQUIRED` 挡回。
- **名额是原子的** —— 「已报 3/4 人」这类数字来自后端，前端**不要自己算剩余席位**，
  以接口返回的 `enrolledCount` / `capacity` 为准（`0006c` 的「别把报名数写成报名条数」）。

## 4. 环境 / 启动坑（只留会阻塞的）

- **三个服务**：API 3000 · AI 服务 8765 · H5 5173（`pnpm dev:app`）。
- ⚠️ **数据库在 Docker 里**（`cb-postgres` / `cb-redis` / `cb-minio`）；Docker Desktop 没起 → API 报连不上库。
- ⚠️ **改 `apps/api` 要 build + 重启**；`prisma generate` 前先停 API。
- ⚠️ **本机 AI 服务处于降级态**（上游理由生成 6.5s > 请求级 5 秒预算）→
  找局页会显示降级条，**这是预期行为**（用户 2026-11-18 拍板：红线不改，演示直接展示降级态）。
- 详细见 `docs/notes/pitfalls.md`（顶部有"已推翻"标记，先读再排查）。

## 5. 外部依赖（缺了会阻塞演示）

- `OPENAI_API_KEY`（MiniMax 中转）：找局页要调模型；**上游有速率限制**。
- `WECHAT_APP_ID` / `WECHAT_APP_SECRET`：**本机是空的** → 真微信授权必然 503，演示走开发码。
  ⚠️ **投递前必须用真机 / 小程序开发者工具验一次真授权**（`0008a-1` 与 `0008a-2` 都**没验过**）。
- **小程序端（`mp-weixin`）没真机跑过** —— 投递前要补。
- `.env`：`VITE_WECHAT_DEV_CODE=dev-wechat-code`、`VITE_API_BASE_URL=http://localhost:3000/api/v1`。

## 6. 参考索引（不重抄，只指路）

- 上一个模块的方案与取舍：`openspec/changes/archive/2026-11-18-0008a-2-c-discovery/design.md` D0–D13
  （**D2 是「设计稿 vs 契约」的处置清单**，0008b 直接复用）
- 坑与误诊：`docs/notes/pitfalls.md`（含 30+ 条「我搞错了什么」）
- 交付基建与 CI：`.github/workflows/ci.yml`（七道：lint/typecheck/test/hooks/Python/OpenSpec/E2E）
- 设计稿与 token：`docs/design/design-system.md`、`apps/app/src/styles/tokens.scss`
  （**字号与行高成对**，行高用 `--cb-lh-*`）

---

## 下一会话的开场白

> 接着做 CityBuddy 的下一个模块。
>
> 1. 先读 `docs/handoff/2026-11-18-0008b-c-detail-and-plaza-开工交接.md` 的「三十秒版」，
>    再看 `docs/handoff/README.md` 顶部的「当前模块」那几行。
>    上一个模块（0008a-2 C 端 AI 找局页）**已实现、已自测、已归档、已合并进 `main` 并推送**。
> 2. 本轮模块：**`0008b`（C 端详情与广场，设计稿 C05 + C02）**——
>    读 `docs/plan/roadmap.md` 模块总表**第 10 行**（验收信号：
>    详情页能报名；广场能浏览并跳详情；**展示区域而非距离**；已下架活动不显示）。
> 3. 开工顺序：读两个设计稿 → 查契约（`GET /activities/{id}`、`GET /activities`、
>    `POST /enrollments/activities/{id}`）→ `/opsx:propose` 出四件产物
>    → **先给用户确认再写代码**。
>    ⚠️ **别照抄设计稿里契约没有的维度**（距离 / 履约率 / 成局次数 / 评分）——
>    先例在 `0008a-2` 的 design.md D2。
> 4. 环境：API（3000）、AI 服务（8765）、H5（5173）都在跑；
>    数据库在 Docker 里（`cb-postgres` / `cb-redis` / `cb-minio`）。
