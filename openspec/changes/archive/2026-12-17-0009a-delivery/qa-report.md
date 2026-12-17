# 归档前自测报告 · 0009a-delivery

> 依据 [`harness/conventions/pre-archive-qa.md`](../../../harness/conventions/pre-archive-qa.md)。
> 自测时间：2026-12-13（本轮 apply 收尾）。
> 环境：Windows 10 Pro / 8GB / Docker Desktop（VM 上限 3.745 GiB）。
>
> **硬约束遵守情况**：本轮自测**没有**新建任何临时测试文件、**没有**改任何既有测试的
> 标题或断言。唯一一次"改代码让检查通过"是修**业务代码**（`apps/api/package.json`
> 的脚本前置），不是改测试 —— 符合约束 2。
> 临时产物只有 `.tmp/fresh-clone`（gitignore 的目录，用于 7.1 的干净检出演练）。

## 一、roadmap 第 16 行的四条验收

| 验收条                           | 判定        | 实测依据                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **compose 一键起**               | ✅ **通过** | 全新空卷（另起 compose project，不碰开发库）`up -d --build` **EXIT=0**；`cb-db-init` **exited(0)**；8 容器 6 healthy；四入口全 200；B 端 `total=19`、C 端经 nginx 反代 `total=18`；重复 `up -d` 计数逐项不变。默认 profile 仍只 4 个基础设施服务。                                                                                                                                                                                                                                                                                                                                                                            |
| **CI 流水线绿**                  | ✅ **通过** | run [`50064412834`](https://github.com/13615817501/citybuddy/actions/runs/50064412834)（`ec1a787`，13:30:41Z→13:38:22Z，**7m41s**）：`conclusion: success`，**8 个 job 逐项 success**（四个 `Image (*)` + node + python + spec + **E2E**）。⚠️ **第一次 run 是 7 绿 1 红的**：`50060353290`（`c4dbf0f`）里既有的 E2E 挂在 39× `TS2307`，根因是 D4 的构建顺序依赖被 Playwright 的 `webServer` 绕过了根脚本；修复提交 `ec1a787` 把前置构建下沉到 `apps/api` 自己的脚本后转绿。**本地 `pnpm test:e2e` 当时是 69 passed / EXIT=0 的** —— 只有 `actions/checkout` 的干净树才复现得出来，这条正是"不接受本地看着没问题"的价值证明。 |
| **镜像能跑**                     | ✅ **通过** | 四个镜像构建成功（api 973MB / ai-service 310MB / admin 341MB / h5 74.6MB）且**容器真起来并响应**：`/health` ×2、`/login` 200、H5 首页 200 + 反代通；`smoke` 在容器化的栈上 **EXIT=0** 全链路通过。⚠️ **CI 只覆盖"构建成功"，"能启动"是本地实测覆盖**（边界已写进 ci.yml 注释与 runbook）。                                                                                                                                                                                                                                                                                                                                    |
| **共享包产出 .d.ts（路径复位）** | ✅ **通过** | `packages/shared/dist/index.d.ts`（718B）+ `.d.ts.map` + `contracts/`；`apps/api/dist/main.js`（2266B）存在、`dist/apps/` 消失；`node dist/main.js` → `Nest application successfully started`。新鲜度断言：改 `MinActivityCapacity` 3→4 → api typecheck **EXIT=1**（`TS2322`，只此一条），改回后 `git diff` 为空。                                                                                                                                                                                                                                                                                                            |

**判定**：四条验收**全部通过**。**没有 P0 阻断项**（见下）。

## 二、逐条 Scenario 覆盖（spec delta 共 5 Requirement / 21 Scenario）

### Requirement 1 · 一键启动整套系统

- ✅ **全新检出一次启动成功** —— 空卷 project 实测：`up -d --build` EXIT=0、启动顺序
  postgres healthy → db-init exited(0) → api healthy → admin/h5；7.1 另在真实
  `git clone` 的干净树上验证了 12 条文档命令全部存在、compose 两个 profile 都能解析。
- ✅ **启动完成即可演示（不是空壳）** —— 空卷 seed 出 `activities=19`（17 OPEN / 1 FULL /
  1 COMPLETED，**18 条在未来**，今天 2026-12-17）；B 端 `GET /admin/activities` `total=19`；
  C 端开发码登录 → JWT → `activities` `total=18`，首条「周六滨江羽毛球新手局」。
- ✅ **基础设施未就绪时应用不崩溃退出** —— `depends_on: service_healthy`（postgres/redis）+
  `service_completed_successfully`（db-init）；ai-service **刻意不被任何服务 depends_on**，
  实测停掉它后其余七个容器照常、C 端仍可用。
- ✅ **必需配置缺失时明确报错** —— `JWT_SECRET` / `PHONE_ENCRYPTION_KEY` 用 `${VAR:?…}`；
  实测置空 → compose **EXIT=1** 且报错**指名变量**。7.1 还修掉一个**绕过该闸**的缺陷：
  `.env.example` 里 `JWT_SECRET` 原为 33 字符占位串（非空 ⇒ 两道闸全绿），已改为留空。
- ✅ **AI 能力缺席时整套仍可启动（降级）** —— 实测 `stop ai-service` 后 C 端可用、
  接口 200、响应带 **`degraded: true`** 与规格要求的引导文案。

### Requirement 2 · 应用镜像可构建且能启动

- ✅ **干净环境构建成功** —— 四个镜像在**本地**（带 `.dockerignore`，上下文 2.38kB）与
  **CI 的 `actions/checkout` 纯净树**上都构建成功（四个 `Image (*)` job 两次 run 全 success）。
- ✅ **构建出的镜像真能启动** —— 见上表「镜像能跑」。⚠️ **CI 不覆盖这一条**（只 build 不 run），
  边界已在 ci.yml 注释块与 runbook「CI 守卫的边界」两处如实写明。
- ✅ **引用了不存在的脚本或产物时构建失败** —— 本轮修掉三处正是这类缺陷：
  api 的 `prisma:generate`（脚本不存在）、admin 的 `COPY …/apps/admin/public`（目录不存在）、
  api 的 `CMD dist/apps/api/src/main.js`（产物路径已复位）。`images` job 从此守着它。
- ✅ **默认依赖源不可达时可切换** —— 三个 `ARG`（`NPM_REGISTRY` / `PRISMA_ENGINES_MIRROR` /
  `PIP_INDEX_URL`）默认官方源、可由 `.env` 覆盖；实测 npmmirror 下 `pnpm install` **156s**
  vs npmjs **3131s**。⚠️ 实测到 `npm_config_registry` 环境变量 **pnpm 不认**，必须写 `.npmrc`。
- ✅ **镜像不含密钥且非特权运行** —— 四个 runner 全为非 root（uid **100 / 999 / 100 / 101**）；
  镜像烘焙的 env 里无密钥类变量（ai-service 的 `GPG_KEY` 来自 `python:3.12-slim` **基础镜像自身**，
  是上游校验用的公钥指纹）；`.dockerignore` 排除 `.env` / `*.pem` / `*.key`。

### Requirement 3 · 每次变更得到可信的验证信号

- ✅ **一次变更跑完全部检查** —— 本地全量：`typecheck` EXIT=0（5 包）· `lint` EXIT=0（7 包）·
  `test` EXIT=0（**946** = shared 115 + admin 45 + app 165 + api 621）· `test:hooks` **9/9** ·
  `test:e2e` **69 passed / 2 skipped / 0 failed** · `smoke` **EXIT=0** ·
  `openspec validate --all --strict` **14/14** · `spec-validate.mjs` EXIT=0。
- ✅ **镜像被改坏时验证失败** —— `images` job 已上线并**两次 run 全绿**；
  `fail-fast: false` 保证四个镜像互不牵连；不写 `needs:` 故不进关键路径。
- ⚠️ **检查无法完成时不得算通过** —— **本轮亲身撞上两次反面案例**：
  ① `docker build … | tail` 把退出码换成 tail 的（构建失败却显示 exit 0）；
  ② `nest build` 因 `tsBuildInfoFile` 在 `dist/` 外 + `deleteOutDir: true` 而
  **退出码 0 却零产出**。两处都已修，并写进 pitfalls 与 runbook（「要看命令自己的退出码」）。
- ✅ **只改文档也给结论** —— 本轮 3 个提交里 `docs(0009a)` 那个只动 openspec 文档，
  CI 的 `spec` job 照跑照给结论。

### Requirement 4 · 共享契约对外发布类型声明

- ✅ **消费方按发布产物取类型** —— api 的 `paths` 指 `packages/shared/dist`；
  实测删掉 `dist` + 清 buildinfo → **EXIT=1、39× TS2307**（证明真读产物）。
- ✅ **改了契约类型立刻可见** —— 见上表「新鲜度断言」（`TS2322: Type '3' is not assignable to type '4'`）。
- ✅ **发布产物缺失时明确报错** —— 同上，39× TS2307，**不静默回落源码**。
  ⚠️ 这条差点测不出来：shared 的 `types` 原指 `./src/index.ts`，TS 的 `paths` 命不中会
  **回落 node 解析读源码** ⇒ 删掉 dist 后 typecheck 仍 EXIT=0（**假阴性**）。改 `types` 后才真失败。
- ✅ **发布形态变化不连带打断既有消费方** —— `main` / `exports` **一个字节没动**；
  admin（`transpilePackages`）、app（vite alias）、api-client、api 的 jest 四条解析路径全绿
  （946 单测 + 69 e2e 为证）。

### Requirement 5 · 交付文档与实际配置一致

- ✅ **照文档从零跑通** —— 7.1 的干净检出演练。**发现并当场修掉三处「照着做会卡」**：
  `pnpm --filter @citybuddy/api prisma:seed`（脚本不存在，EXIT=1）→ 改 `pnpm db:seed`；
  「`pnpm dev` 起所有 Node 服务」（**不含 C 端 H5**，`apps/app` 无 `dev` 脚本、pnpm 静默跳过）
  → 三处文档改正；`.env.example` 的 `JWT_SECRET` 占位串绕过必填闸 → 改为留空。
- ✅ **改配置的同一轮内改文档** —— 按 `config-docs-sync`：`infra/docker/README.md`、
  `docs/runbooks/local-dev.md`、`.env.example`、`docs/plan/roadmap.md`、`README.md`、
  `CLAUDE.md`、`AGENTS.md`、`harness/conventions/*` 均与配置改动**同提交**。
- ✅ **文档不承诺没验证过的事** —— 反向也做了：把**原先文档里承诺了但没验证的**说法
  逐条改正（CI 表原写 `spec` job 跑 `openspec validate`，实际只跑 `spec-validate.mjs`；
  `node` job 原写含 OpenAPI 漂移检查，实际没有）。design/proposal 里被实测推翻的判断
  也都就地标注（proposal 顶部加了「apply 阶段修订」框，design D4.1/D4.2/D4.3 各补了推翻记录）。

## 三、🛡️ 盲区（代码里明显没处理的地方）

1. **`nest start --watch` 不会重建 shared** —— `ensure:shared` 只在脚本启动那一刻跑一次。
   api dev 起来之后再改 `packages/shared`，api 侧会**静默用旧类型**。
   已在 runbook 的 FAQ 里写明手动重建；**没有做 watch 联动**（要引入 `pnpm -r --parallel build --watch`
   或 turborepo 类工具，属独立改造）。
2. **`api:local` 镜像 973MB，把 devDependencies 也打进了生产镜像** ——
   runner 阶段 `COPY --from=builder /app/node_modules`。不影响"能跑"，
   已记入 `infra/docker/README.md` 的「已知的后续优化」。
3. **`citybuddy/api:init` 是 2.33GB 的 builder 阶段镜像** —— db-init 需要 `src/`，
   runner 镜像里没有。与 `api:local` 共享层，实际占盘不相加。已记入同一小节。
4. **`JWT_REFRESH_SECRET` 全仓无人读取**（`grep` 零命中，refresh token 实际用 `JWT_SECRET` 签）。
   已在 `.env.example` 里注明「填不填都不影响行为」，**没有删**（分开 access/refresh 密钥
   将来是对的，但那是独立改动）。
5. **`pnpm plan` 结构上不可能显示 0009a** —— `scripts/plan-status.mjs` 只解析第一个
   `| # | 模块 |` 表、且要求 **≥7 列**，而 ③「交付与作品集」表只有 **6 列**，
   并且脚本在第一个表结束后就 `break`。所以它输出「▶ 全部模块已归档」是**工具缺陷**。
   ⇒ tasks 7.3 写的验证方法（「`pnpm plan` 的输出反映新状态」）**基于错误前提，不可达成**。
6. **`degraded: true` 在 AI 在线时也会出现** —— 根因是 minimax 未返回 `extract_intent`
   结构化结果 + 单请求 5s 预算被 ~14s 的模型往返耗尽 ⇒ `ai-service.client.ts:72-76`
   短路掉 embedding 调用。**既有行为、非 0009a 引入**（证据链见 design 风险表），
   本轮未修，也**不属于本能力的边界**（那是检索/AI 行为，归 `ai-prompt-change`）。

## 四、修复 Action Items

**P0：无。**（判据：规格被违反 / 数据会损坏 / 安全边界被突破 / 接口行为与文档不符 ——
四条都不成立。第 5、6 项是工具与既有行为，不阻断归档。）

1. ~~**[P1] 等 CI 第二次 run 的 E2E 结论落地**~~ → **已闭环（2026-12-13）**：
   run `50064412834` `conclusion: success`，8 个 job 逐项绿，含 E2E。见第一节。
2. **[P2] `scripts/plan-status.mjs` 支持 6 列的 ③ 表**（或统一两张表的列）。
   在此之前 `pnpm plan` 会对 0009a / 0009b 输出错误的「已归档」。
   ⇒ 建议归入 `0009b-portfolio-docs`（那个 change 本来就要重写 roadmap 与 README）。
3. **[P2] api 镜像瘦身**：runner 阶段改用 `pnpm deploy` 或二次 `--prod` 安装，
   去掉 devDependencies（973MB → 预计 300MB 量级）。另开 change。
4. **[P2] `apps/admin` 补自己的 `eslint.config.mjs` + `@next/eslint-plugin-next`**。
   现在 B 端的 `eslint . --max-warnings 0` 跑在**根配置**上，Next 专属规则一条都没生效，
   而 `next build` 会警告插件缺席。⚠️ 预期会冒出存量违规，**必须独立成 change**
   （会改变闸门行为）。详见 pitfalls 2026-12-13 那条。
5. **[P3] `JWT_REFRESH_SECRET` 要么接上、要么删掉** —— 现在是个"看着像安全配置、
   实际无人读取"的变量，容易给人虚假的安全感。
6. **[P3] 考虑给 `apps/app` 补裸 `dev` 脚本**（或把根 `dev` 改成显式列三个服务），
   让 `pnpm dev` 名副其实。本轮**刻意没做** —— 那会改变 C 端开发行为
   （裸 `dev` 该默认哪个平台？），应由 `0011`（B 端 UI 补全）或 C 端模块自己决定。
7. **[P3] shared 一旦有可被裸 Node 加载的产物**，api 里那批**复制出来的常量**
   （`common/constants/*.ts`）就能删掉、改回真导入 —— 消掉一处 `AGENTS.md`
   明令禁止的"把 packages/ 的代码复制到 app 里"。design D4.1 已记为「遗留机会」。

## 五、结论

**无 P0，四条验收全部通过，可以归档**（按 `pre-archive-qa.md` 的判定表：
「无 P0 → 直接执行归档」）。

⚠️ 但**归档不自行执行**，等用户明确发话（既定约定：先让用户看效果点头，再 archive）。
CI 已真绿（run `50064412834`），所以"等 CI"这个前置条件**已经解除**。

Action Item 2–7 建议写进收尾交接单的「别改回去 / 待办」，而不是只留在本报告里
（按约定：Action Item 要落到文件里）。
