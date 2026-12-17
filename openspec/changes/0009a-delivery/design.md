# Design

## Context

动机见 `proposal.md` — Why；可观察行为见 `specs/delivery-infrastructure/spec.md`。这里只记
**当前状态里决定方案的几个事实**（全部本轮实测或读码确认）：

| #   | 事实                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 出处                                                                                     |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 1   | 容器内 `registry.npmjs.org` **不可达**（`Connection reset by peer`），`registry.npmmirror.com` 可达                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `docker run --rm node:22-alpine wget …` 实测                                             |
| 2   | 宿主机能装依赖，是因为**用户级** pnpm 配置指向 npmmirror；仓库 `.npmrc` 里**没有 `registry` 行**，不会进容器                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `pnpm config get registry` / `.npmrc`                                                    |
| 3   | `corepack enable` 后第一次跑 pnpm 会**联网下载 pnpm 自身**，走的是 npmjs，不受 `.npmrc` 的 registry 影响                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | admin 镜像实测失败栈：`corepack … ECONNRESET host: registry.npmjs.org`                   |
| 4   | `docker compose up -d` 现在是本地开发手册的**第 3 步**，第 5 步才是 `pnpm dev` —— 两者抢同样的端口（3000 / 3001 / 5173 / 8765）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `docs/runbooks/local-dev.md:26-38`                                                       |
| 5   | api 与 admin 的 tsconfig `paths`、app 的 vite `alias` **都直接指向 `packages/shared/src`**，三者都不读 shared 的 `package.json` 出口                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `apps/api/tsconfig.json:29`、`apps/admin/tsconfig.json:18`、`apps/app/vite.config.ts:25` |
| 6   | api 的 **jest 没有 shared 的 `moduleNameMapper`** → 它走 node 解析，吃的正是 `package.json` 的 `main`（今天是 `src/index.ts`）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `apps/api/jest.config.js`                                                                |
| 7   | `apps/api/prisma/*.ts`（seed 等）与所有 `scripts/*.mjs` **都不引用 shared** → 构建顺序依赖只落在 api 的 build / typecheck / jest 三处                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | grep 实测                                                                                |
| 8   | api 的 tsconfig `include` 含 `scripts/**/*`，其中 `generate-openapi.ts`、`load-env.ts` 是 TS，**必须编译后跑**（tsx 的 esbuild 不支持 `emitDecoratorMetadata`，Nest DI 会失效）                                                                                                                                                                                                                                                                                                                                                                                                                                              | `apps/api/tsconfig.build.json` 的注释                                                    |
| 9   | `prisma/seed.ts` **已经是幂等的**：全部写操作都是 `upsert`（`user`×4、`activity`×1、`sensitiveWord`×1），**零处**裸 `create`/`createMany`。<br>⚠️ 本行原写「7 处 upsert / 6 处 create → 重复执行会产生重复数据」，那是 `grep -c "create\b"` 把 upsert 里的 `create:` **键**也数进去了的假象，apply 阶段已实测推翻。<br>⚠️ **另需注意「计数一致」不等于「计数正确」**：开发库上连跑两次是 `users=454 activities=21 words=2` 不变，而**全新空卷**上 seed 出来的是 `users=6 activities=19 words=1` —— 差额是历史 seed 版本与测试残留（`upsert` 只增不删，老库永远不会自己回到干净态）。**判断"一键起能不能演示"要看空卷的数字** | grep 计数 + 连跑两次 seed + 空卷 project 实测                                            |
| 10  | 这台机器 **8GB 内存**；api + admin + ai + H5 + 2 个 Chromium 曾把内存吃干导致进程被系统杀                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 交接单 §3                                                                                |
| 11  | 仓库**没有 `.dockerignore`**（apply 阶段发现）—— `COPY apps/admin ./apps/admin` 在 `pnpm install` **之后**执行，会把宿主机的 `apps/admin/node_modules`（pnpm 符号链接指向宿主 store，进容器即失效）与 `.next` 拷进镜像**覆盖**容器内装好的那份；构建上下文还含 `node_modules` / `.venv` / `.git`（GB 级）                                                                                                                                                                                                                                                                                                                    | `ls -a` 无 `.dockerignore` + Dockerfile 的 COPY 顺序                                     |

## Goals / Non-Goals

**Goals:**

- `docker compose` 一条命令起整套（含 C 端 H5），且**不破坏**现有「只起基础设施 + `pnpm dev`」的日常开发流。
- 四个镜像在这台机器上**真能构建、真能启动**，并把这个结论变成 CI 里的常驻守卫。
- api 的产物回到 `dist/main.js`，且**只有 api 一侧**承担这个变化。

**Non-Goals:**

- 不追求镜像最小化 / 不引入 distroless、多平台构建（`buildx --platform`）。
- 不做镜像签名、漏洞扫描、SBOM。
- 不把 shared 改成对外发布的 npm 包（仍是 workspace 私有包）。
- 不在本轮统一四端的 shared 解析方式（见 D4：只动 api）。

## Decisions

### D1 依赖源做成**构建参数**，默认 npmjs，本地从 `.env` 覆盖

**问题**：事实 1–3 —— 不改这一条，任何 `docker build` 在这台机器上都过不了 `pnpm install`。

**方案**：三个 Node 镜像统一加

```dockerfile
ARG NPM_REGISTRY=https://registry.npmjs.org
ENV COREPACK_NPM_REGISTRY=${NPM_REGISTRY}
RUN npm config set registry ${NPM_REGISTRY} --location=global
```

compose 侧从 `.env` 透传（`build.args.NPM_REGISTRY: ${NPM_REGISTRY:-https://registry.npmjs.org}`），
`.env.example` 里给 **npmmirror 作为注释掉的示例**，而不是默认值。

`COREPACK_NPM_REGISTRY` 是必须的 —— 事实 3：corepack 下载 pnpm 自身不看 `.npmrc` 的 registry，
只认这个环境变量。少了它，`npm config set` 白做。

**备选与取舍**：

| 备选                                      | 为什么不选                                                                                              |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 仓库 `.npmrc` 直接写 `registry=npmmirror` | 把**本地网络环境**写进版本库；CI 的 GitHub runner 到 npmjs 更快更稳，反而被拖慢，且镜像源限流时会随机红 |
| Dockerfile 里写死 npmmirror               | 同上，且换机器/换网络就要改被版本管理的文件（违反 spec 的「外部可配置」场景）                           |
| 基础镜像里预装 pnpm，绕开 corepack        | 治不了 `pnpm install` 本身要拉包；且 `packageManager` 字段与预装版本会漂移                              |

### D2 compose 用 `profiles` 隔离：默认仍是基础设施，`--profile full` 才是整套

**问题**：事实 4 + 事实 10 —— 如果四个应用服务默认就起，那么手册第 3 步的
`docker compose up -d` 会和第 5 步的 `pnpm dev` 抢 3000 / 3001 / 5173 / 8765，
**现有开发流当场坏掉**；8GB 内存也扛不住「容器版 + dev 版」两套同时在跑。

**方案**：应用服务（api / ai-service / admin / h5）与 init 服务统一挂
`profiles: ["full"]`。两条命令各司其职，写进 runbook：

```bash
docker compose up -d                  # 日常开发：只起基础设施（与今天完全一致）
docker compose --profile full up -d --build   # 一键起整套（验收用的那条）
```

**备选与取舍**：

| 备选                                                                        | 为什么不选                                                                                |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 全部默认起，开发时改用 `docker compose up -d postgres redis minio` 显式点名 | 把「显式点名」的负担推给每天要做的事，去伺候偶尔做一次的演示；且手册第 3 步要重写，容易漏 |
| 另开 `docker-compose.app.yml`，用 `-f a -f b` 合并                          | 「一键」变成要记两个 `-f`；两个文件的 service 名/网络/依赖要手工保持同步                  |
| 用 compose 的 `include:` 自动带入                                           | `include` 会无条件生效，等于「全部默认起」，同样撞端口                                    |
| 应用服务改用别的宿主端口（13000 等）避开冲突                                | 演示地址与文档、e2e、`.env` 里的 `API_CORS_ORIGINS` 全要跟着分叉，得不偿失                |

### D3 数据库初始化：一次性 init 服务 + 让 seed 真幂等

**方案**：`profiles: ["full"]` 下加一个 `db-init` 服务（`restart: "no"`），
`depends_on: postgres(condition: service_healthy)`，跑 `prisma migrate deploy` 然后 seed；
api / admin `depends_on: db-init(condition: service_completed_successfully)`。
这样「应用等初始化完成再起」是 compose 语义保证的，不是靠 `sleep` 碰运气。

✅ **seed 已经是幂等的，不需要改**（apply 阶段实测更正）：全部写操作都是 `upsert`，
连跑两次 `users` / `activities` / `sensitive_words` 三个计数一字不变。
原本担心的「第二次 up 数据翻倍」不存在。
仍然保留一条断言任务（连跑两次计数不变）—— 它是 compose 重复启动场景的守卫，
将来谁往 seed 里加了裸 `create`，这条会当场发现。

**备选与取舍**：

| 备选                                                             | 为什么不选                                                                  |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------- |
| api 容器的 entrypoint 里跑 migrate                               | 让运行镜像持有 DDL 权限；多副本启动时会并发跑迁移；api 镜像不再「纯运行时」 |
| init 容器只 migrate、seed 留手工                                 | 违反用户拍板的「up 完即可用」；演示前还得记一条命令                         |
| 靠 `healthcheck` + `depends_on` 等 postgres，seed 用固定 `sleep` | 时序靠猜，慢机器上随机失败 —— 正是本项目反复踩的那类「症状伪装成产品 bug」  |

### D4 shared **只发类型声明**；api 全链路统一吃产物；只动 api 一侧

> ⚠️ 标题与 D4.1 都在 apply 阶段被实测改写过：原方案是「CJS + ESM **双格式**产物」，
> 最终落地是 **`emitDeclarationOnly`，一个 `.js` 都不发**。理由见 D4.1。

**问题**：事实 5–8。这是本轮风险半径最大的一处，拆成四个子决定。

**D4.1 产物形态 —— 只发声明，不发 JS；`main`/`exports` 不动，但 `types` 必须改**

> ⚠️ **本节在 apply 阶段被实测推翻并重写**（2026-12-13）。原方案是「CJS + ESM 双格式产物 +
> `exports` 条件分流 + api 删 `paths` 走 node 解析」，前提是**api 运行时要 require shared 的实现**。
> 实测这个前提不成立：
>
> - `pnpm --filter @citybuddy/api build` 后 `node dist/apps/api/src/main.js` **能正常启动**
>   （Nest 逐个模块初始化完成）；
> - 产物里 `grep "@citybuddy/shared"` **只命中 `.d.ts`**，没有任何运行时 `require`；
> - 原因是一条**有意为之的既有约定**：api 全仓用 `import type`（类型-only 导入），tsc 会擦除它们。
>   `apps/api/src/common/constants/*.ts` 里多处注释写明「`@citybuddy/shared` 是只发源码的包，
>   而 `apps/api` 是 CommonJS」，为此把常量**复制**了一份到 api 内 —— 交接单「别改回去的十条」
>   第一条「api 不运行时 import shared 的值」说的就是它。
> - 唯一的**值**导入出现在测试里（`apps/api/test/activity.service.spec.ts:27` 等），
>   而 jest 有 transform，能直接加载 `.ts` —— 所以测试也一直是绿的。
>
> 结论：**`docs/notes/pitfalls.md:167` 的 `emitDeclarationOnly` 思路是对的**，
> 本设计原先说它「单独不成立」判断有误（错在假设了 api 有运行时依赖）。

**方案（最终落地版）**：`packages/shared` 增加一份 `tsconfig.build.json`，一遍 `tsc`
产出 `dist/` —— **`emitDeclarationOnly: true`**，所以只有 `dist/index.d.ts`（718 B）+
`.d.ts.map` + `dist/contracts/*.d.ts`，**没有任何 `.js`**（`rootDir: src`，排除 `test/`）。

**为什么不发 JS**（apply 阶段补的理由，原来打算发的）：shared 是 `moduleResolution: "bundler"`，
源码里是**不带扩展名**的相对导入（`./contracts/common`）。照发 ESM 的话，产物在**裸 Node**
下必然 `Cannot find module '.../contracts/common'` —— 要发就得同时补扩展名或做双格式打包，
而那会牵动 admin 的 webpack、app 的 vite alias、api 的 jest 三条**已经绿着**的解析路径。
既然实测证明**没有一个消费方需要 shared 的运行时 JS**（api 是 `import type`、
admin 走 `transpilePackages`、app 走 vite alias），发 JS 就是纯成本零收益。

`package.json` 的 `main` / `exports` **不动**（仍指向 `src/index.ts`），
只把 `build` 从 `tsc --noEmit` 换成真产出。

⚠️ **但 `types` 必须改**（`./src/index.ts` → `./dist/index.d.ts`）—— 这是 apply 阶段
被一次**假阴性**逼出来的：不改 `types`，「api 是否真在读产物」这条断言**测不出来**。
删掉 `packages/shared/dist` 再跑 api 的 typecheck，结果是 **EXIT=0** ——
因为 TS 的 `paths` 命不中时会**回落到 node 解析**，而 node 解析读的正是 `types` 指的源码，
于是悄悄用源码通过了。改指 `dist` 之后重测（并清掉 `tsconfig.tsbuildinfo`），
才是真失败：**EXIT=1，39× `TS2307: Cannot find module '@citybuddy/shared'`**。

改由 **api 侧的 `paths`** 指向 `dist`：

```jsonc
// apps/api/tsconfig.json
"paths": {
  "@citybuddy/shared": ["../../packages/shared/dist"],
  "@citybuddy/shared/*": ["../../packages/shared/dist/*"]
}
```

这样 api 的 tsc program 里 shared 的输入**只剩 `.d.ts`** —— 声明文件不参与 `rootDir` 推断，
于是 `rootDir` 能收回 `./src`，产物回到 `dist/main.js`（正是 roadmap 第 310 行要的那个复位）。

**为什么不动 `main`/`exports`**：那三条解析路径会同时被牵动 ——
admin 的 webpack（`transpilePackages` + tsconfig paths）、app 的 vite `alias`、
api 的 jest（无 `moduleNameMapper`，走 node 解析吃 `main`）。
今天的形态它们全都能工作，改 `main` 是拿三条已绿的路径去换一个并不需要的收益。
**只动 api 一侧**正是用户 2026-12-13 拍板的范围。

顺带：`"./contracts/*": "./src/contracts/*.ts"` 这条子路径出口**全仓无人使用**（grep 实测 0 命中）——
本轮**不删**。它指向源码，与「main 仍指向 src」的现状一致；删它属于契约出口的破坏性变更，
收益为零、风险非零。

**遗留机会（本轮不做，另开 change）**：shared 一旦有了可被 Node 直接加载的产物，
api 里那批**复制出来的常量**（`common/constants/*.ts`）就可以删掉、改回真导入 ——
那能消掉一处 `AGENTS.md` 明令禁止的「把 packages/ 的代码复制到 app 里」。
但它会推翻「api 不运行时 import shared 的值」这条既有约定，牵动面大，不在 0009a 范围内。

**D4.2 api 侧改动 —— `paths` 指向 `dist`、收 `rootDir`、拆 scripts 的编译**

- `apps/api/tsconfig.json`：`@citybuddy/shared` 的两条 `paths` 从 `../../packages/shared/src`
  改指 `../../packages/shared/dist`（**不是删掉** —— api 的 `moduleResolution` 是 node10，
  不认 `exports`；保留 `paths` 才能确定性地命中声明文件），`rootDir` 从 `"../../"` 收回 `"./src"`。
- `nest-cli.json` 的 `entryFile`：`"apps/api/src/main"` → `"main"`。
- `package.json`：`start` → `node dist/main.js`；`codegen` → 见下。
- **事实 8 的冲突**：`rootDir: src` 与 `include: ["scripts/**/*"]` 不能共存
  （TS 会报 file is not under rootDir）。两条路：

| 备选                                                                        | 取舍                                                                                                                                                 |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 新增 `tsconfig.scripts.json`（rootDir `scripts`，outDir `dist-scripts`）    | `src/` 保持纯运行时，生产镜像不再打进 codegen 工具；代价是 `codegen` 多一步编译，产物路径变 `dist-scripts/generate-openapi.js`。**设计阶段标为推荐** |
| **(实际采用)** 把 `generate-openapi.ts` / `load-env.ts` 移进 `src/scripts/` | 只需一份 tsconfig，最省事；代价是构建工具混进运行时目录、继续被打进镜像                                                                              |

> ⚠️ **最终走了第二条（原标为"非推荐"的那条），因为第一条在实现时被发现根本做不到**：
> `generate-openapi.ts` 要 `import { AppModule } from '../src/app.module'`，而 `AppModule`
> 带着 `emitDecoratorMetadata` 的装饰器 —— 它和 `src/` **本来就属于同一个编译单元**。
> 给它单开一个 `rootDir: scripts` 的配置，就必须把 `src/**` 一起纳进来，
> 那等于把 D4.2 刚收回来的 `rootDir` **再顶破一次**，回到 `dist/apps/api/src/...`。
> 「推荐」那条的前提（scripts 与 src 可分离编译）是错的。
> 落地：`git mv apps/api/scripts/{generate-openapi,load-env}.ts apps/api/src/scripts/`，
> import 改 `../src/app.module` → `../app.module`；三处 `../scripts/load-env` 引用
> （`prisma/seed.ts`、`backfill-phone.ts`、`backfill-emergency-contact.ts`）同步改；
> `codegen` 的产物路径是 **`dist/scripts/generate-openapi.js`**（不是 `dist-scripts/`）。
> 「tsx 不支持 emitDecoratorMetadata，所以 scripts 必须用编译产物跑」那段注释**已搬进**
> `apps/api/tsconfig.build.json`，没丢。

⚠️ 另：`rootDir` 只写在 `tsconfig.build.json` 里，**base 的 `include` 保留 `prisma/**/*`**
（原打算一起移除）。base 还要给 `tsc --noEmit` 与 ts-jest 用，seed / backfill 脚本是它们
要检查的输入；base 里不钉 `rootDir`，所以留着不会触发 TS6059。理由已写进
`apps/api/tsconfig.json:25-28` 的注释。

**D4.3 构建顺序 —— 根脚本显式先建 shared，不留「忘了重建」的口子**

`pnpm -r build` 本身按 workspace 拓扑序，没问题。但 `pnpm typecheck` / `pnpm test` /
`pnpm lint` **不是 build**，不会先建 shared；而 D4.2 之后 api 的**类型**来自 `dist`。
产物缺失会明确报错（这正是规格要的行为），但产物**过期**更糟：改了契约、忘了重建，
`pnpm typecheck` 与 621 个单测会**照样全绿**（对着旧类型检查）。所以根脚本改成：

```json
"typecheck": "pnpm --filter @citybuddy/shared build && pnpm -r typecheck",
"test": "pnpm --filter @citybuddy/shared build && pnpm -r test"
```

多花几秒，换掉一个**静默错误结论**的可能 —— 这正是本项目反复吃亏的那类问题
（「两端各自绿，拼起来不绿」）。

⚠️ 注意此处的失效面与原先设想的不同：api 的 jest 在**运行时**仍通过 node 解析吃到
shared 的 `src`（`main` 没改，且 jest 有 transform 能加载 `.ts`），所以测试跑的**值**永远是新鲜的；
会过期的是 ts-jest 做类型检查时读到的**声明**。也就是说「过期」只影响类型结论，
不影响运行时行为 —— 但它恰恰是类型检查存在的意义，所以仍必须堵。

> ⚠️ **D4.3 原方案不够，被 CI 实测推翻（2026-12-13）**：只在**根脚本**前置构建，
> 保护的仅仅是"走根脚本的人"。推上去之后八个 job 里七个绿、**既有的 e2e job 红**，
> 报 39× `TS2307: Cannot find module '@citybuddy/shared'`。
> 原因是 e2e job 走的是 `pnpm test:e2e` → Playwright → `webServer` 里直接起
> **`pnpm --filter @citybuddy/api dev`**，**绕过了根脚本**，shared 的 `dist` 从未被构建。
> **本地全绿是因为本地 `dist` 早就存在**（gitignore 的产物）；只有 `actions/checkout`
> 的干净工作区才具备复现条件。
>
> **最终修法：把前置构建下沉到 `apps/api` 自己的脚本里**，新增
> `"ensure:shared": "pnpm --filter @citybuddy/shared build"`，并让
> `dev` / `build` / `typecheck` / `test` / `test:watch` / `test:cov` / `test:e2e` / `codegen`
> 全部以它开头。实测（先 `rm -rf packages/shared/dist`）：
> `pnpm --filter @citybuddy/api dev` 自愈 → `Found 0 errors` →
> `Nest application successfully started` → `/health` ok，**TS2307 计数 0**。
>
> **两个被否掉的备选**：① 在 e2e job 里补一行 `--filter shared build` ——
> 只修好 CI 这一个入口，`pnpm --filter @citybuddy/api test`（`CLAUDE.md` 里就写着）、
> `pnpm codegen`（根脚本直接调 api 的 `codegen`，同样不前置）、以及**全新检出后第一次
> `pnpm dev`** 全都还是坏的；② 根 `postinstall` —— 会波及四个 Docker 构建与全部 CI job，
> 拿宽风险面换窄修复不划算。
> 根脚本里那两行前置**保留**（对 `packages/*` 里将来可能出现的同类依赖仍是防线）。
>
> **教训**：构建顺序依赖要修在**被依赖的包自己的脚本**里，让每个入口自给自足；
> 只在聚合层加前置，等于把地雷留给所有不经过聚合层的调用方。已记入
> `docs/notes/pitfalls.md`（「绕过根脚本的入口」那条）。

**D4.4 回滚**

恢复 api 的 `paths`（指回 `packages/shared/src`）与 `rootDir: "../../"`、
`entryFile: "apps/api/src/main"`、`start`/`codegen` 的路径、把 `src/scripts/` 移回 `scripts/`；
shared 的 `build` 改回 `tsc --noEmit`、`types` 改回 `./src/index.ts`
（⚠️ **`main` 与 `exports` 本轮从未改动**，不需要回滚）。
另外 `tsconfig.build.json` 里的 `tsBuildInfoFile` 可以留着 —— 它本身是修 bug 的。
**没有数据迁移**，回滚是纯文件级的。

### D5 admin 镜像改 `output: "standalone"`

现在的 runner 阶段（`infra/docker/admin.Dockerfile:28-37`）拷了根 `node_modules` 与 `.next`，
但**漏拷 `apps/admin/node_modules`**，而 `CMD ["npx", "next", "start"]` 在本地找不到 `next` 时
会**转去 registry 下载** —— 运行时联网装依赖，既慢又是个可用性/供应链风险。

改 `output: "standalone"` 后 Next 自带 trace 出的最小运行时，`CMD` 直接
`node apps/admin/.next/standalone/apps/admin/server.js`，不需要 `npx`、不需要 node_modules。

⚠️ **monorepo 下的已知坑**：必须同时设 `outputFileTracingRoot` 到**仓库根**，
否则 trace 不到 `packages/shared`、`packages/ui`（admin 依赖这两个，事实 5）。
standalone 产物在 monorepo 下会带一层 `apps/admin/` 前缀，`CMD` 的路径要照着写，
别照抄单包项目的文档。

`packages/ui` 在 runner 阶段是否需要单独拷，取决于 trace 结果 —— **实现时以实测为准**，
不要凭这份设计照抄。

### D6 C 端 H5 镜像：nginx 托管静态产物 + 反代 `/api`

新增 `apps/app/Dockerfile`：builder 跑 `uni build`（H5），runner 用 `nginx:alpine` 托管产物。

**关键**：nginx 要反代 `/api` → `http://api:3000`（compose 内的 service name），
构建时**不设** `VITE_API_BASE_URL`，让 H5 走相对路径 `/api/v1`。
理由与 e2e 里那条注释同源（`tests/e2e/playwright.config.ts` 的 webServer 段）：
相对路径 = 同源请求 = 不触发 CORS；写绝对地址反而会被浏览器拦，
且绝对地址里的 `localhost` 在容器网络里指向的是容器自己。

⚠️ 待实测：uni-app H5 的路由模式（hash / history）。若是 history，nginx 需要
`try_files … /index.html` 兜底，否则刷新子路由 404。

### D7 ai-service 容器端口对齐 8765

`apps/ai-service/Dockerfile` 的 `EXPOSE 8000` 与 `CMD --port 8000` 改 8765。
这不是洁癖：compose 里 api 通过 `AI_SERVICE_URL` 找 ai-service，而 8765 是全仓事实源
（`.env.example:66-74` 明确写了「`AI_SERVICE_PORT` 没有任何代码读它」）。
端口不一致的后果是**静默降级** —— 接口照样 200，只是意图走规则版、稠密通道缺席、
理由回退文案，界面上看不出异常（交接单 §2 第 9 条）。

compose 里 `AI_SERVICE_URL=http://ai-service:8765`（service name，不是 localhost）。

### D8 CI 加镜像构建 job：matrix 四个并行，**只 build 不 push**

```yaml
images:
  name: Image (${{ matrix.image }})
  runs-on: ubuntu-latest
  strategy:
    matrix:
      image: [api, ai-service, admin, h5]
  steps:
    - uses: docker/setup-buildx-action@v3
    - uses: docker/build-push-action@v6
      with:
        context: .
        file: <按 matrix 映射>
        tags: citybuddy/${{ matrix.image }}:${{ github.sha }}
        push: false
        cache-from: type=gha
        cache-to: type=gha,mode=max
```

**为什么必须有这个 job**：proposal 里那三类缺陷（不存在的脚本、端口不一致、漏拷依赖）
能在仓库里潜伏半年，直接原因就是**没有任何自动检查构建过镜像**。
本轮人工验证一次，下一次改动照样能把它弄坏 —— 规则要落成机械守卫，不只写进文档。

**取舍**：

- `needs: []`（不依赖 node/python job）→ 与它们并行，不拉长关键路径。
- GitHub runner 到 npmjs 通畅，`NPM_REGISTRY` 用默认值即可（D1 的 ARG 正好让两边各取所需）。
- matrix 而非单 job 顺序构建：四个镜像互不相关，失败时能一眼看出是哪个，且并行省墙钟时间。
- **不做**「启动容器打健康检查」的运行时验证：那需要在 CI 里起 compose 全栈，
  与 e2e job 的职责重叠，且时长不可控。构建成功 + 本地实测启动，两者合起来覆盖 spec 的场景。
  ⚠️ 这意味着 spec「构建出的镜像真能启动」这一场景在 CI 里**不是自动验证的** ——
  如实记在 tasks 的验证方式里，不假装它被守卫了。

### D9 admin 自定义 404（含勘误）

交接单说 `next build` 会报 `no direct app page entry found for /_not-found`。
**实测不复现**：`pnpm --filter @citybuddy/admin build` 退出码 0，`/_not-found` 用内置默认页
正常产出（`○ /_not-found 993 B`）。所以这条不是阻塞项，降为产品层改进：
补 `apps/admin/src/app/not-found.tsx`，用 `packages/ui` 的既有设计语言，
不编造任何数据（遵守「设计稿与契约冲突一律不显示」的红线）。
切到 `output: standalone`（D5）后需**重新确认**这条仍然不复现。

> ✅ **已重新确认（apply 阶段）**：镜像里的 `next build`（`NEXT_OUTPUT_STANDALONE=1`）
> 与宿主的 `next build` **都不再出现**该警告，`/_not-found` 以 **127 B** 正常进路由表
> （内置默认页是 993 B）。⇒ 用户报的欠账 ③ 性质是**产品改进**，不是镜像阻塞项，
> 不需要为本条回来补设计决定。镜像内预渲染的 `_not-found.html` 里能 grep 到
> `页面不存在` / `回到看板` / `重新登录` / `explore_off`，证明换掉的是真产物。

## Risks / Trade-offs

| 风险                                                                                  | 缓解                                                                                                                    |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **shared 产物过期 → 单测静默测旧契约**（D4 最大的隐患）                               | 根 `typecheck`/`test` 前置 `--filter shared build`（D4.3）；并加一条断言任务：改 shared 某个字段类型后 api 必须编译失败 |
| **构建顺序依赖引入新的失败模式**：忘记先建 shared → api 编译报「找不到声明文件」      | 这正是 spec 要的「明确报错而非静默回退」；错误信息要在 runbook 的常见问题里给一条                                       |
| **`--profile full` 与 `pnpm dev` 同时跑 → 端口冲突**                                  | runbook 明确写「二选一」；冲突时症状是端口占用，不是静默错误                                                            |
| **8GB 内存**：4 个应用容器 + 4 个基础设施容器 + 本地 dev 会把内存吃干（事实 10）      | profile 隔离已避免「两套同时跑」；runbook 注明跑 `--profile full` 时别再留 `pnpm dev`；实测时记录峰值内存               |
| **seed 非幂等 → 第二次 up 数据翻倍**（事实 9）                                        | D3 要求先改幂等，并加「连跑两次条数不变」的断言                                                                         |
| **standalone 的 trace 漏掉 workspace 包** → 镜像构建成功但运行时 `Cannot find module` | `outputFileTracingRoot` 设到仓库根；**必须真启动容器验证**，不以「构建通过」结案                                        |
| **npmmirror 与 npmjs 的包内容/可用版本差异** → 本地构建过了 CI 挂（或反之）           | `pnpm install --frozen-lockfile` 以 lockfile 为准，两边解析到同一版本；差异只可能出现在源不可达时                       |
| **CI 时长增加**（四个镜像构建）                                                       | matrix 并行 + gha 缓存；且不进关键路径（`needs: []`）                                                                   |
| **D1 的 ARG 若被误设成不可达源** → 构建失败信息是网络错误，看不出是配置问题           | Dockerfile 里对 ARG 加注释说明；runbook 常见问题补一条「构建卡在 pnpm install → 先看 NPM_REGISTRY」                     |

### 上表的实测结果（2026-12-13，全部跑完后回填）

| 风险                       | 实测结论                                                                                                                                                                                                                         |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| shared 产物过期            | **守卫有效**。改 `MinActivityCapacity` 3→4 并重建 shared 后，api typecheck **EXIT=1**，错误精确到那一条编译期绑定：`activity-capacity.ts(21,14): TS2322: Type '3' is not assignable to type '4'`（**只此一条**，无连带噪音）。   |
| 构建顺序依赖               | **兑现且可控**。缺产物时是 39× `TS2307`（明确报错，非静默）；根脚本前置已让 `pnpm typecheck` / `pnpm test` 自行恢复。⚠️ 但**单独**跑 `--filter api typecheck` 仍会撞，已在 runbook 常见问题里给了对号表。                        |
| 端口冲突                   | **未发生**。默认 profile 实测只解析出 4 个服务，`--profile full` 是 9 个；两条路径从未同时跑过。                                                                                                                                 |
| **8GB 内存**               | **峰值远低于预期**：整套 8 个容器常驻合计约 **404 MB**（h5 7.9 / admin 41 / api 81 / ai-service 65 / postgres 71 / minio 116 / redis 15 / mailhog 5.6 MB），Docker VM 上限 3.745 GiB。⇒ 容器化跑整套**比 `pnpm dev` 省内存**。   |
| seed 非幂等                | **前提不成立**：seed 本来就全是 `upsert`，零处裸 `create`。在**空卷**上连做两次 `up -d`，`users=7 activities=19 words=1 migrations=14` 逐项一致。                                                                                |
| standalone 的 trace 漏包   | **未发生**，但**代价是必须先设 `outputFileTracingRoot`**。真启动验证过：`cb-admin` 内 `which next` 为空却能 `node apps/admin/server.js` 起来、`/login` 返回 200、`✓ Ready in 263ms`；容器内 `wget http://api:3000/health` 也通。 |
| npmmirror / npmjs 版本差异 | **未发生**。`--frozen-lockfile` 两边解析同版本；差别只在速度 —— 同一镜像 `pnpm install` 走 npmmirror **156 s**、走 npmjs **3131 s**。                                                                                            |
| CI 时长                    | **不进关键路径**（无 `needs:`，与其余四个 job 并行），且 `fail-fast: false` 让四个镜像互不牵连。实际时长待 6.3 的真实 run 给出。                                                                                                 |
| ARG 被误设成不可达源       | **踩过，且比预想更阴**：不是「失败」而是「慢到像成功」。`npm_config_registry` 环境变量 pnpm **根本不认**，构建退出码 0、耗时 52 分钟。已改成写 `.npmrc`，并把这条记进 pitfalls 与 `infra/docker/README.md`。                     |

### apply 阶段新增的风险（原表未列）

| 风险                                                                                  | 缓解与实测结论                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **`.dockerignore` 缺失** → 宿主机 `node_modules`（pnpm 符号链接）覆盖容器内装好的那份 | 新增 `.dockerignore`。实测构建上下文从 GB 级降到 **2.38 kB**。`.gitignore` 兜不住：两者管的不是同一件事（`apps/api/prisma/` 要进上下文，`docs/design/screens/` 不该进）。                                                                                                                                                                                                                                                                  |
| **`uv.lock` 记的是绝对 URL** → 配了 `PIP_INDEX_URL` 也照样去 pythonhosted             | 改用 `uv export --frozen --no-dev --no-emit-project` + `uv pip install --system -r`：版本仍由 lock 钉死，文件从配置的 index 取。实测装 33 个包 **7.9 s**。                                                                                                                                                                                                                                                                                 |
| **Prisma 引擎走的是另一个 CDN**（`binaries.prisma.sh`），npm 换源救不了它             | 加 `ARG PRISMA_ENGINES_MIRROR`（实测 npmmirror 的 prisma 二进制镜像可达）。⚠️ 这是「换了镜像源还是挂」的典型：**依赖源不止一个，且彼此独立**。                                                                                                                                                                                                                                                                                             |
| **`tsBuildInfoFile` 在 `dist/` 之外** + `deleteOutDir: true` → 退出码 0 的空构建      | buildinfo 移进 `dist/`。实测：删 `dist` 重建即恢复；原先的症状是 `nest build` 一个字不产出、退出码 0，要到 `pnpm codegen` 才报 `Cannot find module`。                                                                                                                                                                                                                                                                                      |
| **`next build` 的 ESLint 警告**：B 端 lint 闸门缺 Next 规则集                         | 本轮**不修**（Owner 2026-12-13 拍板：专注交付主线，记进 pitfalls）。已记 `docs/notes/pitfalls.md`，含两个备选方案与「选方案 1 会冒出新报错、应独立成 change」的提醒。                                                                                                                                                                                                                                                                      |
| **`pnpm dev` 静默不起 C 端 H5**（`apps/app` 无 `dev` 脚本）                           | 只改文档、不改包配置（补 `dev` 脚本会改变 C 端开发行为，该由 0011 决定）。实测三处错误说法已纠正：`README.md` ×2、`CLAUDE.md`、`docs/runbooks/local-dev.md`。                                                                                                                                                                                                                                                                              |
| **预签名 PUT 地址被 compose 内部名污染** → 封面图直传静默坏掉（tasks 4.10）           | 新增 `S3_PRESIGN_ENDPOINT`，`StorageService.s3ForPresign()` 只在 `getSignedUrl` 处用它，**留空退回原 client**（宿主开发路径实测逐字节不变）。由 `smoke` 捞出：四个入口全 200、页面全有数据，只有 smoke 真的拿地址去 PUT 了。⚠️ 两条死路：改写 URL 的 host（SigV4 把 Host 算进签名 → 403）、把 `S3_ENDPOINT` 改成 localhost（api 容器自己连不上）。⚠️ 不与 `S3_PUBLIC_BASE_URL` 合并（那是 GET 前缀、生产指 CDN，PUT 必须打对象存储本体）。 |

## Migration Plan

分四步落地，**每步独立可验证、可单独提交**（顺序即依赖顺序）：

1. **D1 依赖源** —— 不改它，后面三步在这台机器上一步都验证不了。验证：admin 镜像构建过 `pnpm install`。
2. **D5/D6/D7 镜像本身** —— 四个镜像逐个「构建成功 + 容器启动 + 健康检查通过」。
   此时 compose 还没接它们。
3. **D2/D3 compose 一键起** —— 接上四个服务与 init 服务。验证：`--profile full up -d --build`
   后 C 端与 B 端都能打开、有演示数据、连跑两次数据不翻倍。
4. **D4 shared 产物与 api 路径复位** —— 风险最高的一步，放在最后，且**独立成一个提交**，
   方便单独回滚。验证：`dist/main.js` 存在、`pnpm typecheck`/`test` 全绿、
   api 镜像用新路径启动成功。

**回滚**：每一步都是文件级改动，无数据库迁移、无契约变更（见 proposal — Impact）。
第 4 步的回滚路径见 D4.4；第 1–3 步回滚 = 恢复对应配置文件，compose 的 `full` profile
删掉即回到今天的状态。

## Open Questions

- **镜像 tag 策略**：`infra/docker/README.md:58` 写「tag 用 `git sha`，不要用 `latest`」。
  CI 里用 `${{ github.sha }}` 已满足；本地构建用什么 tag 不影响任何行为，实现时跟随该约定即可。
- **H5 的路由模式**（hash / history）—— 只影响 D6 的 nginx 配置里要不要 `try_files` 兜底，
  不改变方案，实测时定。
- **MailHog 与 Redis 在 `full` profile 下的角色**：当前无代码消费 MailHog；Redis 用于限流缓存。
  两者都保持在默认 profile（基础设施）不动，不为演示额外接线。
