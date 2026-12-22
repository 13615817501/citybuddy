# 0017-uniapp-same-route-query-reload 收尾交接（2026-12-22）

> **写法约定**（与 [`harness/conventions/session-handoff.md`](../../harness/conventions/session-handoff.md) 一致）：
> 正文 **800–1200 字**（中文 + 英文词计），**上限 1500**；验证结果压成一行。
> 已写进 `design.md` / `pitfalls.md` 的内容只写「见 xxx」，不重抄。

**状态**：分支 `feat/0017-uniapp-same-route-query-reload`，**已实现、已自测**，
⚠️ **小程序端未验**（见第 3 节）。
**下一步第一件事**：`git add -A && git commit` ⇒ 推送 ⇒ 开 PR ⇒ **等 CI 绿**（**不自行合并**）。

## 1. 执行顺序

1. `git merge main`（本轮已并入 `main` = `8f4391c` 之后的全部内容）→ 无冲突。
2. `/opsx:apply 0017-uniapp-same-route-query-reload` → 11 条任务全部完成。
3. 验证 → `pnpm lint` / `pnpm typecheck` / `pnpm test` 全绿（退出码 0）；
   `node scripts/spec-validate.mjs` ⇒ 「✅ 全部通过」；
   `openspec validate --all --strict` ⇒ `16 passed, 0 failed`；
   e2e ⇒ `c11`（详情页 + 评价页各 1 条）**先红后绿**，C 端整套 e2e 无回归。
4. 归档 → `/opsx:archive 0017-uniapp-same-route-query-reload`
   （两份 delta 并入主 specs：`c-end-activity-detail` + `activity-feedback`）。
5. 开 PR ⇒ **等 CI 绿** ⇒ **不自行合并**。

## 2. 6 条别改回去（踩过的 / 预防性的，标清）

1. **不许用 `page.reload()` 写这条回归**（**踩过**）：`page.reload()` 会重新加载文档、
   **重建页面实例** ⇒ 恰好把「实例复用」这个 bug 掩盖掉 ⇒ 用例**假绿**。
   真实场景是**同标签页换 hash**（`page.goto()` 到只有 query 不同的地址）。
2. **不许拿 `getCurrentPages()[last].options` 当判据**（**踩过**）：那个 `options`
   是**页面创建那一刻的快照**（uni-h5 的 `setupPage` 里 `decodedQuery(route.query)`
   求值一次就固定了）⇒ 改 URL 后**不更新** ⇒ 拿它比对**永远比不出变化** ⇒
   缺陷原样保留。实时来源：H5 = `window.location.hash`；小程序 = `getCurrentPages()`。
3. **重载前必须先 `resetState()`**（**预防，未踩，但易踩**）：不清的话，
   新数据到达前会**短暂显示上一个活动的团长手机号** ⇒ 用户按 A 的号码联系 B 的团长
   ⇒ **信息泄漏原样复发**，只是换了个触发时机。
4. **评价页改 id 时必须连 `activityId` 一起换**（**预防，未踩，但易踩**）：
   评价**提交**用的也是 `activityId.value` ⇒ 只清界面不改 id，
   **会把评价提交到上一个活动名下**。
5. **不许只改代码不补规格**（**预防，未踩，但易踩**）：评价提交页属于
   `activity-feedback` 能力域（不是 `c-end-activity-detail`）⇒ 只改详情页那份 delta
   会**漏掉一个能力域**。
6. **不赌 `onShow` 的触发时机**（**预防，未踩，但易踩**）：uni-h5 里 `onShow` 挂在
   `onBeforeActivate`（keep-alive 激活）上 ⇒ **同路由换 query 不会触发激活**。
   判据必须是「**比对 id**」（自证），不是「等某个生命周期事件」。

## 3. 易错点（只留最容易踩的 3–5 条）

- **报名接口的真实路径**是 `POST /enrollments/activities/:activityId`
  —— **不是** `POST /activities/:id/enroll`（写错 ⇒ 404，看着像 bug 其实是路径错；
  本轮第一版 e2e 就红在这儿）。报名还要带 `emergencyContactName` + `emergencyContactPhone`
  （缺了 422 `EMERGENCY_CONTACT_REQUIRED`）。
- **e2e 要「先红后绿」才算数**：红在**断言的地方**才算（断言 B 的标题、拿到 A 的标题）；
  红在**别的地方**（路径写错、接口 404）**不算数** —— 本轮踩过一次。
- 详见 `tasks.md` 第 0 组与 `docs/notes/pitfalls.md`（**hash 复用 / onLoad 不触发**那条）。

## 4. 环境 / 启动坑（只留会阻塞的）

- **四个服务**：api 3000 / admin 3001 / H5 5173 / AI 8765。
- **Vite HMR 会留旧 chunk**：切分支后**硬刷 / 新 context**，否则看到的是旧代码。
- e2e 会造测试账号与活动 ⇒ 跑完清理：
  `DELETE FROM users WHERE openid IS NULL OR openid NOT LIKE 'seed%';`
  `DELETE FROM activities WHERE id::text NOT LIKE '00000000-0000-4000-8000-%';`

## 5. 外部依赖（缺了会阻塞演示）

- **无**。本条缺陷与 AI 服务、模型密钥**无关**；
  e2e 跑起来时 ai-service **不在**也能过（内容审核会走**降级**，不影响本用例）。

## 6. 遗留 / 未验（最重要的一节）

- ⚠️ **小程序端未验**（本轮全部复现与验证都在 **H5**）。
  小程序端**没有 hash 路由**、且 `navigateTo` 到同一路由**会新建页面实例**
  ⇒ **大概率不同症状**，但「大概率」**不是结论** ⇒ **不写没有依据的结论**。
  **怎么验**（四步，详见 `tasks.md` 第 4 组）：微信开发者工具打开
  `apps/app` → 登录后进活动 A 的详情页 → 用**分享卡片**在同一个小程序页面栈里
  打开另一个活动 B → 看是否复用实例。若复现 ⇒ 本轮留的 `onShow` 兜底就是修法，
  但仍需**真机**确认 `onShow` 的触发时机 ⇒ 记进 `docs/notes/pitfalls.md`。
- **`tests/e2e/helpers.ts` 的 profile 注入成字符串**（既有缺陷，本轮**没动**）：
  本轮两条 e2e **自己**注入了正确的 `{type:"object"}` 形式（见 `c11-*` 里的
  `injectSession`）⇒ 没被那个缺陷污染，但那个缺陷**还在**（PR #20 的 Action Item）。

## 7. 参考索引（不重抄，只指路）

- 方案与取舍：`design.md` D1–D3（**实现时 D1 的「怎么拿 id」被实测修正了**：
  `getCurrentPages().options` 是快照、不能用 ⇒ 见 `tasks.md` 1.1）
- 逐页排查结论：`tasks.md` 第 3 组
- 坑与误诊：`docs/notes/pitfalls.md`（2026-12-22 那条）
- 改动清单：`apps/app/src/utils/current-route.ts`、
  `apps/app/src/composables/use-route-param-sync.ts`、
  `apps/app/src/pages/activity-detail/index.vue`、
  `apps/app/src/pages/review/submit.vue`、
  `tests/e2e/c11-detail-same-route-reload.spec.ts`、
  `tests/e2e/c11-review-same-route-reload.spec.ts`
