# 0009b-portfolio-docs 收尾交接（2026-12-21）

> **写法约定**（与 [`harness/conventions/session-handoff.md`](../../harness/conventions/session-handoff.md) 一致）：
> 正文压到核心；已写进 `design.md` / `pitfalls.md` / `qa-report.md` 的内容只写「见 xxx」，不重抄。

**状态**：分支 `feat/0009b-portfolio-docs`，**8 个 commit**（含 0012/0013 的 merge 提交），
工作区待提交（本交接单与收尾同步是最后一批），**未推送**。
**下一步第一件事**：开 PR（Owner 2026-12-21 指示；**不自行合并**）⇒
CI 全绿后汇报，等 Owner 确认再普通 merge（不 squash）。
✅ 已于 2026-12-21 归档：`openspec/changes/archive/2026-12-21-0009b-portfolio-docs/`，
主 specs **14 → 15 份**（新增 `portfolio-documentation`）。

## 1. 执行顺序（本轮实际做的）

1. **同步 main** → `git checkout feat/0009b-portfolio-docs && git merge main`
   （保留 WIP 的两个提交，不 rebase / 不 squash；合并无冲突）。
2. **`pnpm plan` 机械守卫** → `node scripts/check-plan-status.mjs`
   ⚠️ 守卫**不能 import 被测解析器**（否则一起瞎）。
3. **ADR ×4** → `docs/adr/0002…0005` + 两处索引。
4. **评测基线报告** → `docs/eval/baseline-2026-12.md`（**不重跑**，用已跟踪产物 + 引用存档）。
5. **demo 脚本 + 9 张截图 + 演示手册** → `docs/portfolio/`。
6. **README 重写** → `README.md`。
7. **收尾** → roadmap / pitfalls / 交接单 / `qa-report.md` / 闸门全跑。

## 2. 别改回去（踩过的 / 预防性的）

1. **评测数字不要重跑、不要覆盖**：2026-12-19 的产物**已随 0012 合进 main 并被跟踪**
   （28 条 query、干净库）。重跑要清库重灌 ⇒ 同一份产物会出现两种口径。
   —— **数字口径的诚实比数字的新鲜重要**。
2. **「密钥 401」这个前提已经过期**（2026-12-21 复测两个 `/models` 都返回 200）。
   文档里凡引用它，必须带**测量日期**；别照抄旧结论。
3. **AI 口径必须引用 2026-11-15 存档，且必须写清「25 条 vs 28 条、不可直接横比」**
   —— **不许拿规则口径冒充 LLM 口径**（踩过：两套 query 数不同）。
4. **截图目录必须是 `docs/portfolio/screenshots/`**（已跟踪）：
   `docs/portfolio/demo-assets/` 被 `.git/info/exclude` 排除 ⇒ README 嵌图会全是死链。
5. **demo 脚本先跑 B 端再跑 C 端**：看板的「AI 检索召回与降级」卡统计**今天**的匹配日志，
   先跑 C 端会让它显示「0% / 静默降级 100% · 异常」——
   那是真实水位，但不是「系统长这样」。**不靠截图暗示，也不靠截图撒谎**。
6. **降级要照实拍**（找局屏当前就是降级的）：降级提示可见**本身就是规格要求**。
7. **别把守卫接到被测代码上**：`check-plan-status.mjs` 自己切表，
   判据与 `plan-status.mjs` **不同源**（防回归时已实测：破坏 ③ 表表头 ⇒ 守卫当场红）。

## 3. 易错点

- **Playwright 打 uni-app**：输入框是 `<uni-textarea>`（不是 `input`）；
  按钮要点 `uni-button` 本身（点里面的 `<span>` 会被外层拦截）。
- **Playwright 打 Next.js**：必须等**水合完成**再操作
  （`load` + `networkidle` + 固定等 3s）—— 否则表单走**原生 GET 提交**，页面弹回登录页，
  看起来像「密码错了」。详见 `docs/notes/pitfalls.md`（2026-12-21 那条）。
- **`next dev` 按需编译**：冷启动首次请求要现编译 3–10 秒，
  探活超时给 5 秒会把「正在编译」误判成「服务挂了」。

## 4. 环境 / 启动坑

- 演示要用**四个服务**（api 3000 / admin 3001 / app 5173 / ai 8765），
  缺一个 demo 脚本会在前置检查处退出。
- **AI 服务要预热**：第一次意图提取要等模型冷启动（2–3 秒），
  而匹配接口的**请求级预算是 5 秒** ⇒ 冷启动那次很容易撞超时走降级。
- 演示库的**活动时间**是写死的旧日期 ⇒ 看板的「本周 / 近 30 天」全是 0；
  本轮用临时 SQL 改成相对「现在」（**脚本不入库**）。
- 本机**清库**别用 `prisma migrate reset`（Prisma 对 AI 代理有硬拦截，需 Owner 明确同意）；
  改用定向 SQL 删脏数据。

## 5. 外部依赖（缺了会阻塞演示）

- `OPENAI_API_KEY`（MiniMax）/ `EMBEDDING_API_KEY`（DashScope）：`.env` 里已有且**当前可用**；
  缺了则 C 端与调试台走降级路径（仍能演示）。
- `.env`：`JWT_SECRET` / `PHONE_ENCRYPTION_KEY` **必填**（compose 用 `${VAR:?…}` 硬拦）。

## 6. 参考索引（不重抄，只指路）

- 方案与取舍：`design.md`（D1 README 顺序 / D2 ADR 选题 / D3 存档与基线分家 /
  D4 数字三件套 / D5 证据清单 / D6 plan-status 按表头解析 / D7 demo 形态 / D8 一处事实多处引用）
- 架构决策：`docs/adr/0002…0005` + `docs/adr/README.md` + `docs/architecture/decisions.md`
- 数字：`docs/eval/baseline-2026-12.md`（当前基线）· `docs/eval/report.md`（2026-11-15 存档，勿改）
- 坑与误诊：`docs/notes/pitfalls.md`（2026-12-21 那 6 条）
- 演示：`docs/portfolio/README.md`（手册）+ `docs/portfolio/demo-tour.mjs`（脚本）
- 自测：`openspec/changes/0009b-portfolio-docs/qa-report.md`
- 任务清单：`tasks.md`（全部已勾选）
