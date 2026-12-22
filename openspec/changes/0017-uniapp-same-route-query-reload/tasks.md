# Tasks

> **本轮只产出规格与计划**（proposal / design / specs / tasks）——
> **不写业务代码**。实现另开执行轮次。
> 按 [`design.md`](design.md) 的依赖顺序：先复现、再定位、再修、再补规格。

## 0. 先把复现钉死（不写代码）

- [ ] 0.1 写一条**失败的** e2e（`tests/e2e/c11-detail-same-route-reload.spec.ts`）：
      在**同一个 page** 上先访问活动 A，再 `page.goto()` 到活动 B
      （⚠️ **只有 hash 不同 ⇒ 不会重新加载文档** —— 这正是真实场景，
      **不要**用 `page.reload()`，那会把问题掩盖掉），
      断言页面显示的是 **B** 的标题，且**不残留** A 的任何内容。
      **验证**：这条用例在修复前**必须红**（红得对：断言的是 B 的标题，
      实测拿到的是 A 的标题）。
- [ ] 0.2 把复现过程写进 `docs/notes/pitfalls.md`
      （症状 / 根因 / 修法 / 教训 四段式）——
      ⚠️ **「onLoad 在 hash 复用时不触发」这件事本身就该进坑表**：
      它不是 uni-app 的 bug，是**页面生命周期与 hash 路由的组合行为**，
      下一个人还会踩。

## 1. 定位「当前路由的 id」怎么拿（跨端）

- [ ] 1.1 确认跨端可用的取法：`getCurrentPages()` 里当前页的 `options`，
      还是 uni 的路由事件（`uni.onPageNotFound` 之类）？
      **要求**：H5 与小程序**都能用**，且**不依赖** uni 的内部实现细节。
      **验证**：写一行临时代码，在 H5 与小程序各打印一次（小程序没法在本机验 ⇒
      **至少把结论写进注释**，标明「小程序端未验」）。

## 2. 修详情页

- [ ] 2.1 `apps/app/src/pages/activity-detail/index.vue`：
      拿到当前路由的 `id`，与已加载的 `activityId` 比对；
      **不一致** ⇒ 先 `resetState()`（design D2），
      再 `loadActivity()` + `loadParticipants()` + `loadHostContact()`。
      ⚠️ **加载前必须清空** —— 否则新数据到达前会短暂显示上一个活动的内容
      （含**团长手机号** ⇒ 会联系错人）。
      **验证**：0.1 那条 e2e 转绿。

- [ ] 2.2 补 spec delta 的 Requirement（「详情页展示的活动与链接一致」），
      并在归档时并入 `openspec/specs/c-end-activity-detail/`。
      **验证**：`node scripts/spec-validate.mjs` 与
      `openspec validate --strict` 通过。

## 3. 排查同类页面（只修**确认有问题**的）

- [ ] 3.1 逐个检查带 query 的页面：广场、找局、个人中心、发局页、详情页。
      对每个页面回答：「URL 的 query 变了、页面被复用时，它显示的是不是旧内容？」
      **验证**：逐页写明结论（有问题 / 没问题 + 为什么）。
- [ ] 3.2 对**确认有问题**的页面照 2.1 修（**不**顺手改没问题的页面）。
      **验证**：每个改动都有对应的 e2e。

## 4. 小程序端（另开核查，本轮不猜）

- [ ] 4.1 小程序端是否同症状（hash 路由不存在，但**页面栈复用**可能类似）
      —— 需要真机或小程序开发者工具验证。
      **验证**：写清「未验」与「怎么验」，**不写没有依据的结论**。

## 5. 收尾

- [ ] 5.1 `pnpm lint` · `pnpm typecheck` · `pnpm test` 全绿；
      `node scripts/spec-validate.mjs` 与 `openspec validate --all --strict` 通过。
      **验证**：贴真实输出与退出码（**不许只写「通过」**）。
- [ ] 5.2 `docs/notes/pitfalls.md` 补「hash 复用 / onLoad 不触发」那条。
- [ ] 5.3 交接单：本轮做了什么、遗留什么（尤其**小程序端未验**）。

## Workflow follow-up

- 实现完成后走 `/opsx:apply` → 验证 → `/opsx:archive 0017-uniapp-same-route-query-reload`
  （把新 Requirement 并入 `openspec/specs/c-end-activity-detail/`）。
- 归档**必须等用户明确发话**。
