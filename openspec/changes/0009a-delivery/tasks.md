# Tasks

> **分组顺序按 `design.md` 的 Migration Plan（依赖顺序），不是 config.yaml 里
> 「契约 → 后端 → AI → 前端 → 测试 → 文档」的字面顺序** —— 两个理由：
> ① D1（依赖源）不先修，这台机器上**任何** `docker build` 都过不了 `pnpm install`，
> 后面每组都无法验证；② D4（shared 产物）风险最高，放最后并独立成提交，方便单独回滚。
> 按 `config-docs-sync` 约定，**文档同步任务就地放在各组内**（同一提交完成），不收到最后。
>
> **本轮无 Prisma schema 变更**，故无「生成迁移」任务（`prisma migrate deploy` 只是被
> compose 的 init 服务**执行**，不新增迁移文件）。

## 1. 依赖源与镜像构建前提（design D1）

- [ ] 1.1 `.env.example` 增加 `NPM_REGISTRY` 段：默认 `https://registry.npmjs.org`，
      并把 npmmirror 作为**注释掉的示例**给出，注明「容器内到 npmjs 不可达时改这行」。
      **验证**：`grep -n NPM_REGISTRY .env.example` 有命中，且默认值是 npmjs。
- [ ] 1.2 三个 Node 侧镜像（`apps/api/Dockerfile`、`infra/docker/admin.Dockerfile`、
      新建的 `apps/app/Dockerfile`）统一加 `ARG NPM_REGISTRY` +
      `ENV COREPACK_NPM_REGISTRY=${NPM_REGISTRY}` + `npm config set registry`。
      ⚠️ `COREPACK_NPM_REGISTRY` 不可省 —— corepack 下载 pnpm 自身**不看** `.npmrc` 的 registry。
      **验证**：`docker build --build-arg NPM_REGISTRY=https://registry.npmmirror.com
    -f infra/docker/admin.Dockerfile .` 能走过 `pnpm install` 这一步（贴真实输出，不看结论看日志）。
- [ ] 1.3 把本轮 propose 阶段实测到的坑**当场**记入 `docs/notes/pitfalls.md`：
      容器内 npmjs `Connection reset`、npmmirror 可达、宿主机能装是因为用户级 pnpm 配置
      而仓库 `.npmrc` 没有 registry 行、corepack 走 npmjs 不受 `.npmrc` 影响。
      **验证**：新增段落含这四条，且写了「症状 / 根因 / 修法」三段式（与该文件既有条目同构）。

## 2. B 端自定义 404（design D9）

> 放在镜像之前，好让第 3 组的 admin 镜像验证**覆盖**到这个新页面。

- [ ] 2.1 新增 `apps/admin/src/app/not-found.tsx`：用 `packages/ui` 既有设计语言，
      提供「回到看板」与「重新登录」两个出口，**不编造任何数据**（遵守「设计稿与契约冲突
      一律不显示」红线）。**验证**：`pnpm --filter @citybuddy/admin build` 退出码 0，
      路由表里 `/_not-found` 的 Size 从内置默认页的 993 B 变为新页面的值（证明真被换掉了）。
- [ ] 2.2 复验勘误：确认切到 `output: standalone`（3.3）之后 `next build` **仍然不报**
      `no direct app page entry found for /_not-found`。**验证**：贴 build 输出；
      若此时才复现，把它从「产品改进」升格为「镜像阻塞项」并回到 design 补一条决定。
- [ ] 2.3 同步 `harness/conventions/frontend-ui-conventions.md`：若 404 页引入了新的
      布局约定（如空态出口按钮的形态），在既有「空态」相关小节补一句。
      **验证**：`grep -n "not-found\|404" harness/conventions/frontend-ui-conventions.md` 有命中，
      或明确判定「无新约定」并在提交信息里写清。

## 3. 四个镜像：能构建、能启动（design D5 / D6 / D7）

- [ ] 3.1 `apps/api/Dockerfile`：删掉不存在的 `pnpm --filter @citybuddy/api prisma:generate`，
      改走根脚本 `pnpm db:generate`（`prisma generate --schema apps/api/prisma/schema.prisma`）。
      **验证**：`docker build -f apps/api/Dockerfile -t citybuddy/api:local .` 退出码 **0**
      （⚠️ 不要用 `| tail` 之类管道，那会把 docker 的退出码换成 tail 的 —— 本轮已踩过）；
      `docker run` 起容器后 `curl -f http://localhost:3000/health` 返回就绪。
- [ ] 3.2 `apps/ai-service/Dockerfile`：`EXPOSE 8000` 与 `CMD --port 8000` 改 **8765**。
      **验证**：构建退出码 0；起容器后 `curl -f http://localhost:8765/health` 返回就绪。
- [ ] 3.3 `infra/docker/admin.Dockerfile`：`next.config.ts` 加 `output: "standalone"` 与
      `outputFileTracingRoot`（指向**仓库根**）；runner 阶段 CMD 改
      `node <standalone 产物路径>/server.js`，**去掉 `npx`**（运行时不得联网装依赖）。
      **验证**：构建退出码 0；起容器后 `curl -f http://localhost:3001/login` 返回 200，
      且容器日志里**没有** npx 下载 next 的痕迹。
      ⚠️ standalone 在 monorepo 下产物会带 `apps/admin/` 前缀，路径以**实测**为准，
      不要照抄单包项目的文档；`packages/ui` 是否需单独拷也以 trace 结果为准。
- [ ] 3.4 新增 `apps/app/Dockerfile` + nginx 配置：builder 跑 `pnpm --filter @citybuddy/app build:h5`，
      runner 用 `nginx:alpine` 托管产物；nginx 反代 `/api` → `http://api:3000`（compose service name），
      构建时**不设** `VITE_API_BASE_URL`（走相对路径 = 同源 = 不触发 CORS）。
      实测 H5 的路由模式，若是 history 则补 `try_files … /index.html`。
      **验证**：构建退出码 0；起容器后首页返回 200，且页面能取到接口数据（证明反代通了）。
- [ ] 3.5 核对 spec 的安全场景：四个镜像的 runner 阶段均以**非 root** 用户运行、
      镜像内**不含任何密钥**（`docker run --rm --entrypoint sh <image> -c 'env'` 不含密钥值）。
      **验证**：逐个贴出 `USER` 指令与 env 检查结果；缺 `USER` 的补上。
- [ ] 3.6 记录实测数据：四个镜像的构建时长、镜像体积、容器常驻内存
      （8GB 机器约束，`design.md` 的风险表要用真实数字而不是估计）。
      **验证**：数字写进 `infra/docker/README.md` 的新增小节「本机构建实测」。
- [ ] 3.7 同步 `infra/docker/README.md`：Dockerfile 表补 `apps/app/Dockerfile` 一行、
      修正 admin 的路径说明、构建命令补 `--build-arg NPM_REGISTRY` 的用法、
      写清 standalone 形态与「运行时不联网」的约定。
      **验证**：`grep -n "apps/app/Dockerfile\|NPM_REGISTRY\|standalone" infra/docker/README.md`
      三项都有命中。

## 4. compose 一键起（design D2 / D3）

- [ ] 4.1 `prisma/seed.ts` 改幂等：6 处 `create`/`createMany` 换成按自然键的 `upsert`
      或加入口判定。**验证**：写一条可重复执行的断言（脚本或单测）——
      连跑两次 seed，活动条数与用户条数**不变**；贴两次查询的真实计数。
- [ ] 4.2 `docker-compose.yml` 增加四个应用服务，统一挂 `profiles: ["full"]`；
      环境变量一律用 **service name**（`DATABASE_URL` 指向 `postgres` 且带
      `?connection_limit=20`、`AI_SERVICE_URL=http://ai-service:8765`、
      `REDIS_URL=redis://redis:6379`、`S3_ENDPOINT=http://minio:9000`）；
      `build.args` 透传 `NPM_REGISTRY`。**验证**：`docker compose config --profiles full`
      能解析通过，且输出的 `DATABASE_URL` 里含 `connection_limit=20`。
- [ ] 4.3 增加一次性 `db-init` 服务（`profiles: ["full"]`、`restart: "no"`）：
      等 postgres healthy → `prisma migrate deploy` → seed → 退出；
      api / admin `depends_on: db-init: condition: service_completed_successfully`。
      **验证**：`docker compose --profile full up -d --build` 后
      `docker compose ps` 显示 db-init 为 `exited (0)`，api 状态为 running。
- [ ] 4.4 验收主场景（spec「一键启动整套系统」）：**删掉命名卷**模拟全新检出，
      `cp .env.example .env` 并填必需项 → `docker compose --profile full up -d --build` →
      打开 C 端与 B 端。**验证**：贴出 C 端活动列表**有数据**、B 端活动管理页**有数据**的
      截图或 DOM 文本；并贴 `docker compose ps` 全绿。
- [ ] 4.5 回归验收（spec 之外但不能坏）：不带 profile 的 `docker compose up -d`
      行为与今天**完全一致** —— 只起 postgres / redis / minio / mailhog，
      且随后 `pnpm dev` 能正常占用 3000 / 3001 / 5173。**验证**：贴 `docker compose ps`
      只有 4 个基础设施服务；`pnpm dev` 起得来、无端口冲突。
- [ ] 4.6 错误路径（spec「必需配置缺失时明确报错」）：故意清空 `PHONE_ENCRYPTION_KEY`
      后 `--profile full up`。**验证**：api 容器**启动失败**且日志指名缺的是哪个变量
      （贴日志），不是静默起一个半残服务。
- [ ] 4.7 降级场景（spec「AI 能力缺席时整套仍可启动」）：`docker compose --profile full stop ai-service`
      后访问 C 端智能找局。**验证**：页面可用、返回结果**标明已降级**（贴页面文本或接口响应里的
      `degraded` 标记），不是整条链路不可访问。
- [ ] 4.8 重复启动（spec「启动完成即可演示」的边界）：在 4.4 的基础上再 `up -d` 一次。
      **验证**：活动条数不翻倍（呼应 4.1）；db-init 重复执行不报错。
- [ ] 4.9 同步 `docs/runbooks/local-dev.md`：新增「一键起整套（演示用）」小节写清
      `--profile full` 那条命令、与日常开发流「二选一不可同时跑」（端口冲突）、
      容器内访问地址 vs 宿主机地址的差异、内存注意事项（8GB）。
      **验证**：文档里两条命令并存且写明了互斥；`grep -n "profile full" docs/runbooks/local-dev.md` 有命中。

## 5. 共享包产物与 api 路径复位（design D4）

> ⚠️ 本组**独立成一个提交**，方便单独回滚（回滚路径见 design D4.4）。

- [ ] 5.1 `packages/shared`：两遍 `tsc` 产出 `dist/cjs`（+ `{"type":"commonjs"}`）、
      `dist/esm`（+ `{"type":"module"}`）、`dist/types`；`package.json` 的 `exports`
      条件分流且 **`types` 在最前**；`main`/`types` 指向产物；删掉全仓无人使用的
      `./contracts/*` 子路径出口（grep 实测 0 命中）。**不引入新构建依赖**。
      **验证**：`pnpm --filter @citybuddy/shared build` 后三个目录都存在且
      `dist/types/index.d.ts` 非空；`node -e "require('@citybuddy/shared')"` 在 api 目录下不报错。
- [ ] 5.2 `apps/api/tsconfig.json`：删掉 `@citybuddy/shared` 的两条 `paths`，
      `rootDir` 从 `"../../"` 收回 `"./src"`；`include` 移除 `scripts/**/*` 与 `prisma/**/*`
      （改由 5.3 的独立配置编译）。**验证**：`pnpm --filter @citybuddy/api typecheck` 通过，
      且报错信息里**没有** "is not listed within the file list of project" / rootDir 冲突。
- [ ] 5.3 新增 `apps/api/tsconfig.scripts.json`（rootDir `scripts`、outDir `dist-scripts`）
      编译 `generate-openapi.ts` 与 `load-env.ts`；`tsconfig.build.json` 的 include 只留 `src/**/*`；
      把「scripts 必须用编译产物跑（tsx 不支持 emitDecoratorMetadata）」那段注释**搬过来**，别丢。
      **验证**：`pnpm --filter @citybuddy/api codegen` 跑通，
      `git diff --exit-code openapi.json packages/api-client/src/generated` 输出为空。
- [ ] 5.4 `apps/api/nest-cli.json` 的 `entryFile`：`"apps/api/src/main"` → `"main"`；
      `package.json` 的 `start` → `node dist/main.js`、`main` 保持 `dist/main.js`、
      `codegen` 指向 `dist-scripts/generate-openapi.js`。
      **验证**：`pnpm --filter @citybuddy/api build` 后 **`apps/api/dist/main.js` 存在**
      且 `apps/api/dist/apps/` 目录**不再存在**（贴 `ls apps/api/dist`）。
- [ ] 5.5 根 `package.json`：`typecheck` 与 `test` 前置
      `pnpm --filter @citybuddy/shared build &&`，堵住「改了契约忘了重建 → 单测静默测旧类型」。
      **验证**：删掉 `packages/shared/dist` 后直接 `pnpm test`，api 的单测**因缺产物而失败**
      （而不是静默通过）；随后 `pnpm test` 能自行恢复并全绿。
- [ ] 5.6 新鲜度断言（spec「改了契约类型立刻可见」）：临时把 shared 里某个字段类型改掉，
      确认 api 侧**编译失败**，再改回来。**验证**：贴出那条真实的编译错误，然后 `git diff` 为空。
- [ ] 5.7 `apps/api/Dockerfile` 的 `CMD` 改 `dist/main.js`，并在 builder 阶段显式
      **先构建 shared 再构建 api**（`pnpm --filter @citybuddy/api build` 不会自动带依赖包）。
      **验证**：重新构建镜像（退出码 0）+ 起容器 + `curl -f /health` 就绪。
- [ ] 5.8 全量回归：`pnpm typecheck` · `pnpm lint` · `pnpm test`（基线 946 条）·
      `pnpm test:hooks` · `pnpm test:e2e`（基线 69 passed / 2 skipped / 0 failed）·
      `pnpm --filter @citybuddy/api smoke`。**验证**：逐项贴真实输出，数字不得低于基线；
      ⚠️ 跑 e2e 前不要留手工起的实例（8GB 内存，交接单 §3）。
- [ ] 5.9 同步文档：`apps/api/tsconfig.json` 里那段解释 rootDir 的注释改写为「已复位」的说明；
      `apps/app/README.md:103,170` 的旧产物路径；`docs/plan/roadmap.md:310` 的待办销账；
      `docs/notes/pitfalls.md:154-167` 那条「留给 0009 的根本修法」补上**实测结论**
      （⚠️ 该条建议的 `emitDeclarationOnly` 单独并不成立 —— 只发声明不发 js，api 运行时
      require 不到实现，且 `paths` 仍指向 src 时源码依然是 program 输入、rootDir 推断不变）。
      **验证**：`grep -rn "dist/apps/api/src/main.js" apps docs/runbooks infra README.md`
      只剩历史交接单（`docs/handoff/**` 不改，那是快照）。

## 6. CI 镜像守卫（design D8）

- [ ] 6.1 `.github/workflows/ci.yml` 新增 `images` job：matrix 四个镜像
      （api / ai-service / admin / h5）、`docker/setup-buildx-action` +
      `docker/build-push-action`、`push: false`、`tags: citybuddy/<name>:${{ github.sha }}`、
      `cache-from/to: type=gha`、`needs: []`（与既有 job 并行，不进关键路径）。
      **验证**：`node -e "require('js-yaml')"` 之类的方式或 `actionlint` 校验 YAML 合法；
      本地 `docker build` 四个镜像的 file 路径与 job 里 matrix 映射**逐一对得上**。
- [ ] 6.2 确认既有四个 job（node / python / spec / e2e）**一行未改** ——
      e2e 那条欠账已由 PR #8 实证销账，本轮不动它。
      **验证**：`git diff main -- .github/workflows/ci.yml` 只有新增的 `images` job。
- [ ] 6.3 push 分支并实测 CI 全绿 —— 这是「CI 流水线绿」验收的**唯一有效证据**，
      不接受「本地看着没问题」。**验证**：贴出 CI run 的结论（五个 job 全绿）与链接。
- [ ] 6.4 如实记录守卫边界：CI 只验证「镜像**构建**成功」，**不**验证「容器能启动」
      （那需要在 CI 里起 compose 全栈，与 e2e job 职责重叠且时长不可控）。
      **验证**：在 `docs/runbooks/local-dev.md` 的 CI 小节写明这条边界，
      对应 spec 的「构建出的镜像真能启动」场景标注为**本地实测覆盖、CI 不覆盖**。

## 7. 集成验证与收尾

- [ ] 7.1 从零演练一遍「面试官路径」：`git clone`（或全新目录）→ 照
      `docs/runbooks/local-dev.md` 一字不差地操作 → 打开 C 端与 B 端。
      **验证**：全程**不需要**任何文档之外的口头知识；每处卡住都回去改文档（spec
      「交付文档与实际配置一致」的主场景）。
- [ ] 7.2 `openspec validate 0009a-delivery --type change` 通过；
      `node scripts/spec-validate.mjs` 通过。**验证**：贴输出。
- [ ] 7.3 更新 `docs/plan/roadmap.md` 第 16 行（`0009a-delivery`）的状态为已实现，
      并按该表既有风格写清四条验收各自的实测结论（含**未达成的**，如实写）。
      **验证**：`pnpm plan` 的输出反映新状态。
- [ ] 7.4 归档前自测（`harness/conventions/pre-archive-qa.md`）：按该文件的格式出自测报告，
      四条验收逐条给「通过 / 未通过 / 未运行」，不得声称「应该能过」。
      **验证**：报告落在 change 目录内，P0 项为空或已列明。

## Workflow follow-up

- 用户确认效果后再 `/opsx:archive 0009a-delivery`（**归档要等用户明确发话**，不自行归档）。
- 归档后 push 分支 → 开 PR → CI 绿 → merge（**不 squash**，与 PR #8 同口径）。
- 写收尾交接单到 `docs/handoff/`，并给出下一会话开场白（下一个模块是 `0011` B 端 UI 补全，
  已建档在本地分支 `feat/0011-b-end-ui-completion`）。
