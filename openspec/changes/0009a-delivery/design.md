# Design

## Context

动机见 `proposal.md` — Why；可观察行为见 `specs/delivery-infrastructure/spec.md`。这里只记
**当前状态里决定方案的几个事实**（全部本轮实测或读码确认）：

| #   | 事实                                                                                                                                                                            | 出处                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 1   | 容器内 `registry.npmjs.org` **不可达**（`Connection reset by peer`），`registry.npmmirror.com` 可达                                                                             | `docker run --rm node:22-alpine wget …` 实测                                             |
| 2   | 宿主机能装依赖，是因为**用户级** pnpm 配置指向 npmmirror；仓库 `.npmrc` 里**没有 `registry` 行**，不会进容器                                                                    | `pnpm config get registry` / `.npmrc`                                                    |
| 3   | `corepack enable` 后第一次跑 pnpm 会**联网下载 pnpm 自身**，走的是 npmjs，不受 `.npmrc` 的 registry 影响                                                                        | admin 镜像实测失败栈：`corepack … ECONNRESET host: registry.npmjs.org`                   |
| 4   | `docker compose up -d` 现在是本地开发手册的**第 3 步**，第 5 步才是 `pnpm dev` —— 两者抢同样的端口（3000 / 3001 / 5173 / 8765）                                                 | `docs/runbooks/local-dev.md:26-38`                                                       |
| 5   | api 与 admin 的 tsconfig `paths`、app 的 vite `alias` **都直接指向 `packages/shared/src`**，三者都不读 shared 的 `package.json` 出口                                            | `apps/api/tsconfig.json:29`、`apps/admin/tsconfig.json:18`、`apps/app/vite.config.ts:25` |
| 6   | api 的 **jest 没有 shared 的 `moduleNameMapper`** → 它走 node 解析，吃的正是 `package.json` 的 `main`（今天是 `src/index.ts`）                                                  | `apps/api/jest.config.js`                                                                |
| 7   | `apps/api/prisma/*.ts`（seed 等）与所有 `scripts/*.mjs` **都不引用 shared** → 构建顺序依赖只落在 api 的 build / typecheck / jest 三处                                           | grep 实测                                                                                |
| 8   | api 的 tsconfig `include` 含 `scripts/**/*`，其中 `generate-openapi.ts`、`load-env.ts` 是 TS，**必须编译后跑**（tsx 的 esbuild 不支持 `emitDecoratorMetadata`，Nest DI 会失效） | `apps/api/tsconfig.build.json` 的注释                                                    |
| 9   | `prisma/seed.ts` **部分幂等**：7 处 `upsert` / 6 处 `create` —— 重复执行会产生重复数据                                                                                          | grep 计数                                                                                |
| 10  | 这台机器 **8GB 内存**；api + admin + ai + H5 + 2 个 Chromium 曾把内存吃干导致进程被系统杀                                                                                       | 交接单 §3                                                                                |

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

⚠️ **seed 必须先改成幂等**（事实 9：6 处 `create`）。否则第二次 `up` 就造出重复活动，
而 spec 的「启动完成即可演示」会变成「启动两次就数据翻倍」。做法：把 `create` 换成
按自然键的 `upsert`，或在 seed 入口做「已有数据则跳过」的判定 —— **二选一在实现时定**，
但必须有一条断言：连跑两次 seed，活动条数不变。

**备选与取舍**：

| 备选                                                             | 为什么不选                                                                  |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------- |
| api 容器的 entrypoint 里跑 migrate                               | 让运行镜像持有 DDL 权限；多副本启动时会并发跑迁移；api 镜像不再「纯运行时」 |
| init 容器只 migrate、seed 留手工                                 | 违反用户拍板的「up 完即可用」；演示前还得记一条命令                         |
| 靠 `healthcheck` + `depends_on` 等 postgres，seed 用固定 `sleep` | 时序靠猜，慢机器上随机失败 —— 正是本项目反复踩的那类「症状伪装成产品 bug」  |

### D4 shared 发**双格式产物**；api 全链路统一吃产物；只动 api 一侧

**问题**：事实 5–8。这是本轮风险半径最大的一处，拆成四个子决定。

**D4.1 产物形态 —— CJS + ESM 双发，零新依赖**

`packages/shared` 跑两遍 `tsc`（不引入 tsup / rollup，遵守「新增依赖前先问能否用现有依赖解决」）：

```
dist/cjs/index.js   + dist/cjs/package.json  {"type":"commonjs"}
dist/esm/index.js   + dist/esm/package.json  {"type":"module"}
dist/types/index.d.ts
```

`exports` 用条件分流，`types` **必须在最前**（TS 的解析顺序要求）：

```json
"exports": {
  ".": {
    "types": "./dist/types/index.d.ts",
    "require": "./dist/cjs/index.js",
    "import": "./dist/esm/index.js"
  }
}
```

为什么必须双发：shared 是 `"type": "module"`，而 api 编译成 **commonjs**（事实 5 的 tsconfig）。
只发 ESM 就要依赖 Node 22.12+ 的 `require(esm)`；只发 CJS 则任何未来 ESM 运行时消费方都要返工。
两遍 tsc 的成本是构建时几秒，换掉这两个不确定性是划算的。

顺带：`"./contracts/*": "./src/contracts/*.ts"` 这条子路径出口**全仓无人使用**（grep 实测 0 命中）——
本轮删掉，避免留一个指向源码的旁门。

**D4.2 api 侧改动 —— 删 `paths`、收 `rootDir`、拆 scripts 的编译**

- `apps/api/tsconfig.json`：删掉 `@citybuddy/shared` 的两条 `paths`（让它走 node 解析 →
  shared 的 `types` → `dist/types`），`rootDir` 从 `"../../"` 收回 `"./src"`。
- `nest-cli.json` 的 `entryFile`：`"apps/api/src/main"` → `"main"`。
- `package.json`：`start` → `node dist/main.js`；`codegen` → 见下。
- **事实 8 的冲突**：`rootDir: src` 与 `include: ["scripts/**/*"]` 不能共存
  （TS 会报 file is not under rootDir）。两条路：

| 备选                                                                                                                                  | 取舍                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **(推荐)** 新增 `tsconfig.scripts.json`（rootDir `scripts`，outDir `dist-scripts`），`tsconfig.build.json` 的 include 只剩 `src/**/*` | `src/` 保持纯运行时，生产镜像不再打进 codegen 工具；代价是 `codegen` 脚本多一步 `tsc -p tsconfig.scripts.json`，产物路径变 `dist-scripts/generate-openapi.js` |
| 把 `generate-openapi.ts` / `load-env.ts` 移进 `src/scripts/`                                                                          | 只需一份 tsconfig，最省事；代价是构建工具混进运行时目录、继续被打进镜像                                                                                       |

**D4.3 构建顺序 —— 根脚本显式先建 shared，不留「忘了重建」的口子**

`pnpm -r build` 本身按 workspace 拓扑序，没问题。但 `pnpm typecheck` / `pnpm test` /
`pnpm lint` **不是 build**，不会先建 shared；而事实 6 说明 api 的 jest 会直接吃到 shared 的
`package.json` 出口 → 产物缺失就报错，产物**过期**则更糟：改了契约、忘了重建，621 个单测
照样全绿（测的是旧类型）。所以根脚本改成：

```json
"typecheck": "pnpm --filter @citybuddy/shared build && pnpm -r typecheck",
"test": "pnpm --filter @citybuddy/shared build && pnpm -r test"
```

多花几秒，换掉一个**静默错误结论**的可能 —— 这正是本项目反复吃亏的那类问题
（「两端各自绿，拼起来不绿」）。

**备选**：给 jest 加 `moduleNameMapper` 把 shared 指回 `src`，测试吃源码、生产吃产物。
**不选** —— 那等于「测过的解析路径」与「发出去的解析路径」不是同一条，
divergence 本身就是要防的缺陷；而且它会掩盖产物缺失/过期的问题。

**D4.4 回滚**

恢复 api 的 `paths` 与 `rootDir: "../../"`、`entryFile: "apps/api/src/main"`、
`start`/`codegen` 的路径，shared 的 `build` 改回 `tsc --noEmit`、`main`/`types` 改回 `src/index.ts`。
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
