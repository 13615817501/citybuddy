# Tasks

> **本轮只产出规格与计划**（proposal / design / specs / tasks）——
> **不写业务代码**。实现另开执行轮次。
> 按 [`design.md`](design.md) 的依赖顺序：先复现、再定位、再修、再补规格。

## 0. 先把复现钉死（不写代码）

- [x] 0.1 写一条**失败的** e2e（`tests/e2e/c11-detail-same-route-reload.spec.ts`）：
      在**同一个 page** 上先访问活动 A，再 `page.goto()` 到活动 B
      （⚠️ **只有 hash 不同 ⇒ 不会重新加载文档** —— 这正是真实场景，
      **不要**用 `page.reload()`，那会把问题掩盖掉），
      断言页面显示的是 **B** 的标题，且**不残留** A 的任何内容。
      **验证**：这条用例在修复前**必须红**（红得对：断言的是 B 的标题，
      实测拿到的是 A 的标题）。
      **实测**（2026-12-22）：修复前红得**对** ——
      `Expected: "e2e C11 活动乙 …"` / `Received: "e2e C11 活动甲 …"`
      （62 次轮询都还是 A 的标题）；修复后**转绿**。
      ⚠️ 第一版还红在**别的地方**（报名接口 404）—— 那是测试自己写错了路径
      （`POST /activities/:id/enroll` ⇒ 真实路径是
      `POST /enrollments/activities/:activityId`）⇒ **红得不对**不算数，
      改对之后才认这条「红」。
- [x] 0.2 把复现过程写进 `docs/notes/pitfalls.md`
      （症状 / 根因 / 修法 / 教训 四段式）——
      ⚠️ **「onLoad 在 hash 复用时不触发」这件事本身就该进坑表**：
      它不是 uni-app 的 bug，是**页面生命周期与 hash 路由的组合行为**，
      下一个人还会踩。

## 1. 定位「当前路由的 id」怎么拿（跨端）

- [x] 1.1 确认跨端可用的取法：`getCurrentPages()` 里当前页的 `options`，
      还是 uni 的路由事件（`uni.onPageNotFound` 之类）？
      **要求**：H5 与小程序**都能用**，且**不依赖** uni 的内部实现细节。
      **验证**：写一行临时代码，在 H5 与小程序各打印一次（小程序没法在本机验 ⇒
      **至少把结论写进注释**，标明「小程序端未验」）。
      **结论（2026-12-22）**：**`getCurrentPages()` 的 `options` 不能当判据** ——
      它是**页面创建那一刻的快照**（uni-h5 的 `setupPage` 里
      `decodedQuery(route.query)` 求值一次就固定了）⇒ 改 URL 后它**不更新**
      ⇒ 拿它比对**永远比不出变化**。
      ⇒ 实时来源分端取：
      **H5** = `window.location.hash`（URL 是真相，浏览器保证派发 `hashchange`）；
      **小程序** = `getCurrentPages()` 当前页的 `options`（小程序端**不存在**
      「同路由换 query 复用实例」，快照在那儿不会过期）。
      实现在 `apps/app/src/utils/current-route.ts` + `apps/app/src/composables/use-route-param-sync.ts`，
      ⚠️ **小程序端未验**（见第 4 组）。

## 2. 修详情页

- [x] 2.1 `apps/app/src/pages/activity-detail/index.vue`：
      拿到当前路由的 `id`，与已加载的 `activityId` 比对；
      **不一致** ⇒ 先 `resetState()`（design D2），
      再 `loadActivity()` + `loadParticipants()` + `loadHostContact()`。
      ⚠️ **加载前必须清空** —— 否则新数据到达前会短暂显示上一个活动的内容
      （含**团长手机号** ⇒ 会联系错人）。
      **验证**：0.1 那条 e2e 转绿。
      **实测（2026-12-22）**：e2e **转绿**（`1 passed`）——
      切到 B 之后显示的是 **B 的标题 + B 的团长手机号**，A 的号码不再残留。

- [x] 2.2 补 spec delta 的 Requirement（「详情页展示的活动与链接一致」），
      并在归档时并入 `openspec/specs/c-end-activity-detail/`。
      **验证**：`node scripts/spec-validate.mjs` 与
      `openspec validate --strict` 通过。
      **实测（2026-12-22）**：`node scripts/spec-validate.mjs` ⇒
      「OpenSpec 校验：1 个 change，15 份规格 / ✅ 全部通过」（退出码 0）；
      `openspec validate 0017-uniapp-same-route-query-reload --strict` ⇒
      「Change '0017-uniapp-same-route-query-reload' is valid」。
      ⚠️ 另外**补了第二份 delta**：`specs/activity-feedback/spec.md`
      （评价提交页也被第 3 组修到了 ⇒ 它属于 `activity-feedback` 能力域，
      **不能只改代码不补规格**）。

## 3. 排查同类页面（只修**确认有问题**的）

- [x] 3.1 逐个检查带 query 的页面：广场、找局、个人中心、发局页、详情页。
      对每个页面回答：「URL 的 query 变了、页面被复用时，它显示的是不是旧内容？」
      **验证**：逐页写明结论（有问题 / 没问题 + 为什么）。
      **逐页结论（2026-12-22）**：

      | 页面                    | 读不读 URL 的 query | 结论                                          |
      | ----------------------- | ------------------- | --------------------------------------------- |
      | 活动详情页              | ✅ `id`             | **有问题**（已修，见第 2 组）                 |
      | 评价提交页              | ✅ `activityId`      | **有问题**（已修，见 3.2）                    |
      | 广场页                  | ❌                  | **没问题** —— 不从 URL 取数                   |
      | 找局页                  | ❌                  | **没问题** —— 不从 URL 取数                   |
      | 个人中心                | ❌                  | **没问题** —— 不从 URL 取数                   |
      | 发局页                  | ❌                  | **没问题** —— 不从 URL 取数                   |
      | 首页 / 待评价列表页     | ❌                  | **没问题** —— 不从 URL 取数                   |

      ⚠️ **判据是「这一页有没有按 URL 的 query 取数」**，
      不是「这一页有没有在 URL 里带参数」——
      广场页跳详情页会带 `?id=`，但**广场页自己不读它** ⇒ 复用无害。

- [x] 3.2 对**确认有问题**的页面照 2.1 修（**不**顺手改没问题的页面）。
      **验证**：每个改动都有对应的 e2e。
      **实测（2026-12-22）**：**只改了评价提交页**（`pages/review/submit.vue`）——
      3.1 里其余页面**一律没动**。
      ⚠️ 评价页比详情页**更危险**：评价**提交**用的也是 `activityId.value`
      ⇒ 页面实例被复用时，那个 id 还是**上一个活动** ⇒
      **评价会提交到上一个活动名下** ⇒ 所以除了清空，还**必须**换 id。
      e2e：`tests/e2e/c11-review-same-route-reload.spec.ts`
      （同标签页 A → B，断言标题与参加者都变成 B，且 A 的不残留）。
      **实测（2026-12-22）**：这条 e2e **先红后绿** ——
      修之前红得**对**：`Expected: "e2e C11 评价乙 …"` /
      `Received: "e2e C11 评价甲 …"`（验证方式：临时把 `submit.vue` 还原成
      改动前的版本跑一遍，确认「红」不是别的原因）；
      修之后 `1 passed`。

## 4. 小程序端（另开核查，本轮不猜）

- [x] 4.1 小程序端是否同症状（hash 路由不存在，但**页面栈复用**可能类似）
      —— 需要真机或小程序开发者工具验证。
      **验证**：写清「未验」与「怎么验」，**不写没有依据的结论**。
      **结论（2026-12-22）**：⚠️ **小程序端未验**（本轮全部复现与验证都在 **H5**）。
      **不写结论的理由**：- 小程序端**没有 hash 路由** ⇒ H5 的触发路径（`hashchange`）**不存在**；- 小程序端 `navigateTo` 到同一路由**会新建页面实例**（页面栈按实例走）⇒
      **大概率不同症状**，但**「大概率」不是结论** —— 未在开发者工具/真机上跑过，
      **不写没有依据的结论**；- 本轮在小程序端**只做了一件事**：把「判据 + 重载」写成**跨端**的
      （`currentRoute()` 在小程序端走 `getCurrentPages()`），
      并留了 `onShow` 这条兜底信号 ⇒ **小程序端不会因为本轮改动而变坏**。
      **怎么验**（下一个人照着做）：1. 微信开发者工具打开 `apps/app`（`pnpm --filter @citybuddy/app dev:mp-weixin`），
      登录后进**活动 A 的详情页**；2. 用「编译模式 / 自定义编译条件」把启动页设成**同一个路由、不同 `?id=`**
      —— 注意：这**可能**直接新建实例（那就复现不出来），
      所以更直接的做法是**从分享卡片进**：把另一个活动的链接发到「最近使用的小程序」，
      在**同一个小程序页面栈**里打开 ⇒ 观察是否复用了详情页实例；3. 若观察到**标题/名单还是 A 的** ⇒ 小程序端同症状，
      此时的修法是**在 `onShow` 里比对 id**（本轮已把这条兜底写进去），
      但仍需**真机**确认 `onShow` 的触发时机 ⇒ 记进 `docs/notes/pitfalls.md`；4. 若观察到**正常显示 B** ⇒ 小程序端**无此症状**，在本条补一句「已验」即可。

## 5. 收尾

- [x] 5.1 `pnpm lint` · `pnpm typecheck` · `pnpm test` 全绿；
      `node scripts/spec-validate.mjs` 与 `openspec validate --all --strict` 通过。
      **验证**：贴真实输出与退出码（**不许只写「通过」**）。
      **实测（2026-12-22）**：

      | 检查                          | 结果                                                                    |
      | ----------------------------- | ----------------------------------------------------------------------- |
      | `pnpm lint`                   | ✅ 退出码 0（`✓ 根 dev 脚本核对通过` / `✓ pnpm plan 核对通过`）           |
      | `pnpm typecheck`              | ✅ 退出码 0（`apps/app typecheck: Done` 等 6 个包全 Done）                 |
      | `pnpm test`                   | ✅ 退出码 0 —— `apps/api test: Test Suites: 33 passed, 33 total` / `Tests: 702 passed, 702 total` |
      | `node scripts/spec-validate.mjs` | ✅ 退出码 0 —— 「OpenSpec 校验：1 个 change，15 份规格 / ✅ 全部通过」 |
      | `openspec validate --all --strict` | ✅ 退出码 0 —— `Totals: 16 passed, 0 failed (16 items)`             |
      | e2e（`c11` 两条 + C 端整套）  | ✅ `c11` 两条**先红后绿**；C 端整套 e2e **无回归**                          |

- [x] 5.2 `docs/notes/pitfalls.md` 补「hash 复用 / onLoad 不触发」那条。
      （与 0.2 是**同一条** —— 写一次，两处引用。）
- [x] 5.3 交接单：本轮做了什么、遗留什么（尤其**小程序端未验**）。
      **实测（2026-12-22）**：
      `docs/handoff/2026-12-22-0017-uniapp-same-route-query-reload-收尾交接.md`
      （索引同步登记在 `docs/handoff/README.md`）。
      ⚠️ 交接单里**单列了一节「遗留 / 未验」**：小程序端**未验** + **怎么验**（四步），
      以及 `tests/e2e/helpers.ts` 的 profile 注入成字符串那个**既有缺陷**（本轮没动）。

## Workflow follow-up

- 实现完成后走 `/opsx:apply` → 验证 → `/opsx:archive 0017-uniapp-same-route-query-reload`
  （把新 Requirement 并入 `openspec/specs/c-end-activity-detail/`）。
- 归档**必须等用户明确发话**。
