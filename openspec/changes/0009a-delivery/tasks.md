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

- [x] 1.1 `.env.example` 增加 `NPM_REGISTRY` 段：默认 `https://registry.npmjs.org`，
      并把 npmmirror 作为**注释掉的示例**给出，注明「容器内到 npmjs 不可达时改这行」。
      **验证**：`grep -n NPM_REGISTRY .env.example` 有命中，且默认值是 npmjs。
- [x] 1.2 两个**已存在**的 Node 侧镜像（`apps/api/Dockerfile`、`infra/docker/admin.Dockerfile`）
      统一加 `ARG NPM_REGISTRY` + `ENV COREPACK_NPM_REGISTRY` + `npm_config_registry`。
      第三个（`apps/app/Dockerfile`）在 3.4 新建时就带上同一组，不单独回头改。
      ⚠️ `COREPACK_NPM_REGISTRY` 不可省 —— corepack 下载 pnpm 自身**不看** `.npmrc` 的 registry。
      ~~⚠️ 用 `ENV npm_config_registry` 而非 `RUN npm config set registry`~~ →
      **实现时证伪：`npm_config_registry` 环境变量 pnpm 根本不认**。设了它，构建"成功"但
      `pnpm install` 走了 **3131 秒（52 分钟）** 去打 npmjs（日志里
      `[WARN] Request took 174470ms: https://registry.npmjs.org/@prisma%2Fclient`）——
      慢到没断连，看着像成功，是最阴的一种失败。改成
      `RUN echo "registry=${NPM_REGISTRY}" >> .npmrc`（写进镜像内的**项目级** npmrc），
      同一步骤降到 **156.2 秒**。三个 Node 侧镜像统一用这个写法。
      **验证（已实测）**：`docker build --build-arg NPM_REGISTRY=https://registry.npmmirror.com
-f infra/docker/admin.Dockerfile .` 走过 `pnpm install`，日志实测 156.2s；退出码 0。
- [x] 1.3 把本轮 propose 阶段实测到的坑**当场**记入 `docs/notes/pitfalls.md`：
      容器内 npmjs `Connection reset`、npmmirror 可达、宿主机能装是因为用户级 pnpm 配置
      而仓库 `.npmrc` 没有 registry 行、corepack 走 npmjs 不受 `.npmrc` 影响。
      **验证**：新增段落含这四条，且写了「症状 / 根因 / 修法」三段式（与该文件既有条目同构）。
- [x] 1.4 **（apply 阶段发现的前置项，原 tasks 未列）** 新增 `.dockerignore`。
      少了它，`COPY apps/admin ./apps/admin` 会把宿主机的 `apps/admin/node_modules`
      （pnpm 符号链接指向宿主 store，进容器即失效）与 `.next` 拷进镜像、**覆盖**容器内
      `pnpm install` 的结果；且构建上下文含 `node_modules` / `.venv` / `.git`（GB 级），
      每次 build 重传一遍。排除 `.env` 同时兑现 spec 的「镜像不含密钥」场景。
      **验证（已实测）**：构建上下文降到 **2.38 kB**（原 GB 级）。
      ⚠️ 第二条验证项「镜像内 `ls apps/admin/node_modules/.pnpm` 存在」**改判为不适用**：
      admin 最终走 `standalone` 产物（3.3），runner 镜像里**本来就不该有** `node_modules`，
      那条断言写下来时还没定 standalone。等价的证据换成：runner 镜像里没有 `next` CLI
      （`docker exec cb-admin which next` 为空），却能 `node apps/admin/server.js` 起来 ——
      说明运行时用的是 trace 出来的自包含产物，不是宿主机拷进去的软链。

## 2. B 端自定义 404（design D9）

> 放在镜像之前，好让第 3 组的 admin 镜像验证**覆盖**到这个新页面。

- [x] 2.1 新增 `apps/admin/src/app/not-found.tsx`：用 `packages/ui` 既有设计语言，
      提供「回到看板」与「重新登录」两个出口，**不编造任何数据**（遵守「设计稿与契约冲突
      一律不显示」红线）。**验证（已实测）**：`pnpm --filter @citybuddy/admin build` 退出码 0，
      路由表里 `/_not-found` 的 Size 从内置默认页的 **993 B → 127 B**；
      镜像内预渲染的 `_not-found.html` 里能 grep 到
      `页面不存在` / `回到看板` / `重新登录` / `explore_off` 四个字符串
      （证明换掉的是**真的产物**，不只是路由表里的一行数字）。
- [x] 2.2 复验勘误：确认切到 `output: standalone`（3.3）之后 `next build` **仍然不报**
      `no direct app page entry found for /_not-found`。**验证（已实测）**：
      admin 镜像构建日志里该警告**不再出现**，`/_not-found` 以 127 B 正常出现在路由表。
      ⇒ 用户报的那条欠账**性质是「产品改进」而非「镜像阻塞项」**，不需要回 design 补决定。
- [x] 2.3 同步 `harness/conventions/frontend-ui-conventions.md`：若 404 页引入了新的
      布局约定（如空态出口按钮的形态），在既有「空态」相关小节补一句。
      **判定：有新约定** —— 该文件原本**没有**「空态」小节（只有 128 行「取消 / 确认两个出口」
      那句强确认的），所以新增一节「路由级空态（404 / 未匹配路由）：必须给出路，且出口要真实可达」，
      含三条可执行约束：出口必须是**已存在可达**的路由（不许编 `/help` 凑数）、
      严禁编造内容、不加遮罩；并往「自查清单」加一条。
      ⚠️ 按 `harness/conventions/README.md`「加新约定的流程」第 2 步（**不能省**），
      同时在 `AGENTS.md` §2 把前端 UI 规范从 ①② 扩到 **③ 路由级空态**，
      并更新 `harness/conventions/README.md` 的索引行 —— 否则规则写了没人读到。
      **验证**：`grep -n "not-found\|404" harness/conventions/frontend-ui-conventions.md` 有命中。

## 3. 四个镜像：能构建、能启动（design D5 / D6 / D7）

- [x] 3.1 `apps/api/Dockerfile`：删掉不存在的 `pnpm --filter @citybuddy/api prisma:generate`。
      ~~改走根脚本 `pnpm db:generate`~~ → **实现时证伪：根脚本在镜像里跑不了**。
      `pnpm db:generate` 定义在**根** `package.json`，而镜像里是
      `pnpm install --filter @citybuddy/api...` 的**过滤安装**，根目录的 devDependencies
      （含 `prisma` CLI）根本没装 ⇒ 换成根脚本只是把「Missing script」换成「找不到 prisma」。
      最终写法：`pnpm --filter @citybuddy/api exec prisma generate`
      （`exec` 走 api 自己的依赖树，`prisma` 在那儿）。
      ⚠️ 同一行还必须先 `pnpm --filter @citybuddy/shared build` ——
      `--filter api build` **不会**自动构建依赖包，症状是 39× `TS2307`（详见 5.7）。
      **验证（已实测）**：`docker build -f apps/api/Dockerfile -t citybuddy/api:local .`
      退出码 **0**（用 `> build.log 2>&1; echo EXIT=$?` 取的，**没接管道**）；
      容器起来后 `/health` 返回 `{"status":"ok"}`。
- [x] 3.2 `apps/ai-service/Dockerfile`：`EXPOSE 8000` 与 `CMD --port 8000` 改 **8765**。
      顺带三处（都是「能构建」的必要条件，不是顺手美化）：
      ① 构建上下文改成**仓库根**（原 Dockerfile 的 `COPY` 路径与注释自相矛盾）；
      ② `uv sync --frozen` 换成 `uv export --frozen --no-dev --no-emit-project` +
      `uv pip install --system -r` —— **`uv.lock` 里记的是 `files.pythonhosted.org` 的绝对 URL**，
      配了 `PIP_INDEX_URL` 也照样去 pythonhosted 下文件（实测 `tls handshake eof`），
      而 `uv export` 只钉版本、由 pip 按配置的 index 取文件，可复现性不丢；
      ③ 加 `ARG PIP_INDEX_URL` + 非 root 用户 + HEALTHCHECK。
      **验证（已实测）**：构建退出码 0，`Installed 33 packages in 95ms`（该步 DONE 7.9s）；
      容器起来后 `http://localhost:8765/health` 就绪。
- [x] 3.3 `infra/docker/admin.Dockerfile`：`next.config.ts` 加 `output: "standalone"` 与
      `outputFileTracingRoot`（指向**仓库根**）；runner 阶段 CMD 改
      `node apps/admin/server.js`，**去掉 `npx`**（运行时不得联网装依赖）。
      ⚠️ **standalone 不能无条件开**（apply 阶段实测）：Windows 上它要在
      `.next/standalone/node_modules` 下建符号链接，没有开发者模式/管理员权限会被拒
      （`EPERM: operation not permitted, symlink …react@19.3.1…`），`next build` 退出码 1 ——
      那会让宿主的 `pnpm build` 在 Windows 上全红。改成由 **`NEXT_OUTPUT_STANDALONE=1`**
      开关控制，**只在 Dockerfile 里设**（容器内是 Linux，不受影响）。
      ⚠️ 还删掉了 runner 里的 `COPY …/apps/admin/public` —— **`apps/admin/` 下没有 `public/` 目录**，
      旧版这行让构建在「install 3131s + next build 62.2s 都成功之后」才挂在 `not found`。
      **验证（已实测）**：构建退出码 0；容器内 `wget http://127.0.0.1:3001/login` → 200，
      日志 `✓ Ready in 263ms`，**没有任何 npx 下载 next 的痕迹**（镜像里 `which next` 为空）。
      ⚠️ standalone 在 monorepo 下产物**确实带 `apps/admin/` 前缀**（实测确认，不是单包文档的 `server.js`）。
      `packages/ui` / `packages/shared` **不需要单独拷** —— trace 已把它们放进
      `.next/standalone/node_modules/`，这是设了 `outputFileTracingRoot` 换来的。
- [x] 3.4 新增 `apps/app/Dockerfile` + nginx 配置：builder 跑 `pnpm --filter @citybuddy/app build:h5`，
      runner 用 nginx 托管产物；nginx 反代 `/api` → `http://api:3000`（compose service name），
      构建时**不设** `VITE_API_BASE_URL`（走相对路径 = 同源 = 不触发 CORS）。
      **实测路由模式 = hash**，所以**不需要** history fallback；但仍写了
      `location / { try_files $uri $uri/ /index.html; }` 兜住直接访问子路径。
      runner 用 `nginxinc/nginx-unprivileged:1.27-alpine`（**监听 8080 而非 80** —— 非 root
      用户绑不了 1024 以下端口），站点配置走 `/etc/nginx/templates/*.template` 由入口脚本
      envsubst 注入 `API_UPSTREAM`，所以**上游地址是运行时的、不是构建时的**。
      ⚠️ `proxy_pass` 用**变量 + `resolver 127.0.0.11`**：写死主机名的话，nginx 在
      **配置解析阶段**就要解析 `api`，api 容器不在时 nginx 直接起不来 ——
      与「AI/上游缺席也要能启动」的要求冲突。
      **验证（已实测）**：构建退出码 0（镜像 74.6 MB）；首页 HTTP 200；
      反代通：`http://localhost:5173/api/v1/...` 拿回的是 **api 自己的 `UNAUTHORIZED` JSON**
      （不是 nginx 的 404）；走完整链路：开发码登录 → 拿到 JWT → `activities` 返回 2 条，
      首条「周六滨江羽毛球新手局」。
- [x] 3.5 核对 spec 的安全场景：四个镜像的 runner 阶段均以**非 root** 用户运行、
      镜像内**不含任何密钥**。
      **验证（已实测）**：`USER` 逐个核对 → api `uid=100(app)`、ai-service `uid=999(app)`、
      admin `uid=100(app)`、h5 `uid=101(nginx)`，**四个都不是 root**。
      env 检查：四个镜像烘焙的环境变量里**没有密钥类变量**；唯一命中的 `GPG_KEY` 来自
      `python:3.12-slim` **基础镜像自身**（上游校验下载用的公钥指纹），不是本项目注入的。
      运行期密钥全部由 compose 的 `environment` 注入，`.dockerignore` 已排除 `.env`。
- [x] 3.6 记录实测数据：四个镜像的构建时长、镜像体积、容器常驻内存
      （8GB 机器约束，`design.md` 的风险表要用真实数字而不是估计）。
      **验证（已完成）**：数字写进 `infra/docker/README.md` 的新增小节「本机构建实测」——
      体积 api 973 MB / ai-service 310 MB / admin 341 MB / h5 74.6 MB（+ `api:init` 2.33 GB）；
      常驻内存合计约 **404 MB**（Docker Desktop 分到 3.7 GB）；
      关键步骤 `pnpm install` 156s（npmmirror）vs 3131s（npmjs）、`next build` ~299s、
      `uv export`+装包 7.9s。
      ⚠️ 同时把两个**已知但不属于本轮**的体积问题如实记在该小节的「已知的后续优化」里：
      api 的 runner 把 devDependencies 也带进了生产镜像（973 MB 的主因，另开 change 瘦身）。
- [x] 3.7 同步 `infra/docker/README.md`：Dockerfile 表补 `apps/app/Dockerfile` 一行、
      修正 admin 的路径说明、构建命令补 `--build-arg NPM_REGISTRY` 的用法、
      写清 standalone 形态与「运行时不联网」的约定。
      **验证（已完成）**：`grep -n "apps/app/Dockerfile\|NPM_REGISTRY\|standalone" infra/docker/README.md`
      三项都有命中；另按 `config-docs-sync` 约定补了三节：`.dockerignore` 不是可选的、
      依赖源三个各自独立（含 `npm_config_registry` / corepack / `uv.lock` 三个实测坑）、
      构建要看 docker 自己的退出码。

## 4. compose 一键起（design D2 / D3）

- [x] 4.1 ~~`prisma/seed.ts` 改幂等~~ → **实测发现它本来就是幂等的，无需改代码**：
      全部写操作都是 `upsert`（`user`×4、`activity`×1、`sensitiveWord`×1），
      **零处**裸 `create`/`createMany`。原 tasks 写的「6 处 create」是
      `grep -c "create\b"` 把 upsert 里的 `create:` 键也数进去的假象（design 事实 9 已更正）。
      **验证（已实测）**：连跑两次 `pnpm db:seed`，两次退出码均为 0，且
      `users=454 activities=21 sensitive_words=2` **三次计数完全一致**（基线 / 第一次后 / 第二次后）。
      断言保留在 4.8（compose 重复启动场景）。
- [x] 4.2 `docker-compose.yml` 增加四个应用服务，统一挂 `profiles: ["full"]`；
      环境变量一律用 **service name**（`DATABASE_URL` 指向 `postgres` 且带
      `?connection_limit=20`、`AI_SERVICE_URL=http://ai-service:8765`、
      `REDIS_URL=redis://redis:6379`、`S3_ENDPOINT=http://minio:9000`）；
      `build.args` 透传 `NPM_REGISTRY`。**验证（已实测）**：`docker compose config --profiles full`
      解析通过，`DATABASE_URL` 里含 `connection_limit=20`（欠账 ② 销账），
      `AI_SERVICE_URL` = `http://ai-service:8765`。
      ⚠️ 两处**故意不一样**的地址对（受众不同，写成一样会静默坏）：
      `S3_ENDPOINT=http://minio:9000`（服务端）vs `S3_PUBLIC_BASE_URL=http://localhost:9000/citybuddy`
      （浏览器取封面图）；admin 的 `API_URL=http://api:3000/api/v1`（Node 进程服务端 fetch）
      vs `NEXT_PUBLIC_API_URL=http://localhost:3000/api/v1`（**build 时内联**给浏览器）。
      ⚠️ `NPM_REGISTRY` 用 YAML 锚点 `x-registry-args` 统一给三个 Node 侧镜像，
      避免三处各写一遍漂移。
      ⚠️ api 的 `NODE_ENV: development` 是**刻意的**：生产下 `WECHAT_DEV_CODE` 被忽略、
      匹配限流也不再豁免，一键起的演示环境就没法用开发码登录了。已在 compose 里写明注释。
- [x] 4.3 增加一次性 `db-init` 服务（`profiles: ["full"]`、`restart: "no"`）：
      等 postgres healthy → `prisma migrate deploy` → seed → 退出；
      api / admin `depends_on: db-init: condition: service_completed_successfully`。
      ⚠️ 它的镜像是 **`citybuddy/api:init`**，`build.target: builder` ——
      不能用 api 的 runner 镜像：seed 脚本 `import ../src/common/...`，而 runner 里**没有 `src/`**。
      代价是这个一次性镜像 2.33 GB（与 `api:local` 共享层，占盘不相加），
      换来的是**运行镜像保持干净**。已记入 `infra/docker/README.md`。
      **验证（已实测）**：`docker compose --profile full up -d --build` 退出码 **0**，
      `docker compose ps` 里 `cb-db-init` 是 `exited (0)`，api / admin / ai-service / h5
      四个均 `running (healthy)`。
- [x] 4.4 验收主场景（spec「一键启动整套系统」）：模拟全新检出 →
      `docker compose --profile full up -d --build` → 打开 C 端与 B 端。
      ⚠️ **实现方式改了，理由如下（原写法是破坏性的）**：原 tasks 要求「**删掉命名卷**」，
      那会连带删掉用户的本地开发库。改用**等价且不破坏**的做法：另起一个 compose project
      （`-p citybuddy-fresh`）。compose 的**卷没有写 `name:`**（实测卷名是
      `citybuddy_pgdata` 这种「项目名前缀」形式），所以换 project 就拿到**全新的空卷**；
      而四个应用服务都写了**显式 `image:`**（`citybuddy/api:local` 等，与 project 无关），
      所以能 `--no-build` **复用已构建的镜像**，不必重跑十几分钟的构建。
      代价是 `container_name` 也是显式的（`cb-*`），必须先把原 project `down` 掉
      （`down` **不带 `-v`**，原卷原地保留）。收尾用 `-p citybuddy-fresh down -v`，
      **只删 `citybuddy-fresh_*`**，实测原 `citybuddy_*` 四个卷一个没少。
      **验证（已实测，全新空卷上逐项过）**：- `up -d` **退出码 0**；启动顺序符合设计：postgres healthy → `cb-db-init` 跑完
      **Exited (0)**（`OOMKilled=false`）→ api healthy → admin / h5 起来。- `docker compose ps`：8 个 running（6 个 healthy）+ `cb-db-init` exited(0)，**全绿**。- 四个入口 HTTP **200**：`:3000/health`、`:8765/health`、`:3001/login`、`:5173/`。- **空卷上 `migrate deploy` + `seed` 的产物**：`_prisma_migrations=14`、
      `users=6`、`activities=19`（17 OPEN / 1 FULL / 1 COMPLETED）、`sensitive_words=1`。- **B 端有数据**：`POST /auth/login/admin` 拿到 JWT →
      `GET /admin/activities?page=1&pageSize=3` 返回 **`total = 19`**，
      三条分别是「上周末的骑行局（已结束）/ 黄浦拼球局（已满员）/ 城市漫游：老建筑打卡」。- **C 端有数据（且证明 nginx 反代通）**：经 `:5173/api/v1/auth/login/wechat`
      用开发码登录拿到 JWT → `:5173/api/v1/activities` 返回 **`total = 18`**，
      首条「周六滨江羽毛球新手局」。- **容器内服务发现**：`docker exec cb-admin wget http://api:3000/health` 与
      `docker exec cb-h5 wget http://api:3000/health` 都返回 `{"status":"ok",…}`。- H5 首页是**真产物**：`<title>CityBuddy</title>` + `/assets/index-DYlzGAHI.js`。
      ⚠️ **顺带纠正一个此前基于"脏库"的判断**：本轮早先在用户的开发库上测得的基线是
      `users=455 activities=21 sensitive_words=2`，而**全新空卷上是 `6 / 19 / 1`**。
      差额是历史 seed 版本与测试残留堆出来的（seed 全是 `upsert`，**只增不删**，
      所以老库永远不会自己回到干净状态）。⇒ **判断"一键起能不能演示"要看空卷的数字**，
      不能看开发库的数字。同时这也说明种子数据的时间是**相对"现在"**算的、没有过期
      （空卷上 19 条活动里 **18 条在未来**，最早 2026-12-19、最晚 12-29，今天 12-17）。
- [x] 4.5 回归验收（spec 之外但不能坏）：不带 profile 的 `docker compose up -d`
      行为与今天**完全一致** —— 只起 postgres / redis / minio / mailhog，
      且随后 `pnpm dev` 能正常占用 3000 / 3001 / 5173。
      **验证（已实测）**：`docker compose up -d` 退出码 0，`docker compose ps` **只有 4 个**
      基础设施容器（cb-postgres / cb-redis / cb-minio / cb-mailhog）；
      `docker compose config --services` = `mailhog minio postgres redis`，
      `--profile full config --services` = 9 个（多 `db-init api admin ai-service h5`）。
      宿主侧三个端口全部拿到且 HTTP 200：3000（pid 15104，api）· 3001（pid 12588，admin）·
      5173（pid 12640，H5）。**无端口冲突**。
      ⚠️ **但原 tasks 的前提是错的，实测纠正**：`pnpm dev` **不会**占用 5173 ——
      它是 `pnpm --parallel --filter "./apps/*" --filter "./packages/*" dev`，
      而 `apps/app` 的 `package.json` 里**没有 `dev` 脚本**（只有 `dev:h5` / `dev:mp-weixin` /
      `dev:app`，uni-app 要显式选平台），pnpm 对缺脚本的包**静默跳过、不报错**。
      实测日志里只有 `apps/admin dev$` 与 `apps/api dev$` 两个包；5173 要另跑
      `pnpm dev:app` 才起得来（本轮就是这么验的）。`packages/*` 也都没有 `dev` 脚本。
      ⇒ **这是 0009a 之前就存在的文档缺陷，不是本轮引入的**，但它直接违反 spec 的
      「交付文档与实际配置一致」，所以本轮把三处错误说法都改了：
      `README.md` 的「快速开始」与「命令」、`CLAUDE.md` 的「常用命令」、
      `docs/runbooks/local-dev.md` 的第 5 步（另加一条 `pnpm db:seed` ——
      原「快速开始」漏了种子数据，照着做完是个空库）。
      **没有改 `apps/app/package.json` 去补 `dev` 脚本**：那是改变 C 端开发行为的配置改动，
      且 0011 正要动 C 端 UI，该由它自己决定；本轮只让文档说真话。
- [x] 4.6 错误路径（spec「必需配置缺失时明确报错」）：故意清空 `PHONE_ENCRYPTION_KEY`
      后 `--profile full up`。**验证（已实测）**：compose **退出码 1**，
      报错直接**指名变量**（`${PHONE_ENCRYPTION_KEY:?…}` 的 required variable 形式），
      不是静默起一个半残服务。`JWT_SECRET` 同样处理、同样实测。
      ⚠️ 实测时是把变量在 shell 里置空传给 compose，**没有改用户的 `.env`**
      （写 `.env` 被 `guard-boundaries` 拦，这是对的）。
- [x] 4.7 降级场景（spec「AI 能力缺席时整套仍可启动」）：`docker compose --profile full stop ai-service`
      后访问 C 端智能找局。**验证（已实测）**：页面可用、接口 200，响应里
      **`degraded: true`**，`summary` 给出规格要求的引导文案；其余七个容器不受影响。
      ⚠️ compose 里 **ai-service 刻意不写 `depends_on: api`、api 也不 `depends_on` ai-service 的健康**
      —— 否则 AI 缺席会**阻塞整套启动**，直接违反这条场景。
      （另：本轮还观测到 `degraded: true` 在 AI **在线**时也会出现，根因是 minimax 没返回
      `extract_intent` 结构化结果 + 单请求 5s 预算被 14s 的模型往返耗尽 ⇒
      `ai-service.client.ts:72-76` 短路掉 embedding 调用。**这是既有行为、不是 0009a 的缺陷**，
      证据链见 design 的风险表；不在本轮修。）
- [x] 4.8 重复启动（spec「启动完成即可演示」的边界）：在 4.4 的基础上再 `up -d` 一次。
      **验证（已实测，且改在干净库上做 —— 比在开发库上更有说服力）**：
      第二次 `up -d` 退出码 **0**，`cb-db-init` 仍是 **exited (0)**（重复执行不报错），
      计数**逐项完全一致**：`users=7 activities=19 words=1 migrations=14`（呼应 4.1）。
      ⚠️ `users` 由 6 变 7 是**我在 4.4 里用开发码真的登录了一次**、建了个新账号，
      **不是 seed 翻倍** —— 两次 up 之间的那一次变化有明确来源，两次 up 前后则一字不差。
- [x] 4.9 同步 `docs/runbooks/local-dev.md`：新增「一键起整套（演示用）」小节写清
      `--profile full` 那条命令、与日常开发流「二选一不可同时跑」（端口冲突）、
      容器内访问地址 vs 宿主机地址的差异、内存注意事项（8GB）。
      **验证（已完成）**：`grep -n "profile full" docs/runbooks/local-dev.md` 多处命中；
      两条命令以对照表形式并存且写明互斥；地址差异用一张「受众」表列清
      （`S3_ENDPOINT` vs `S3_PUBLIC_BASE_URL`、`API_URL` vs `NEXT_PUBLIC_API_URL`、
      H5 的 `API_UPSTREAM` 是运行时的）。
      ⚠️ 顺带修掉两处**照着做会卡**的文档缺陷（与 7.1「不需要文档之外的口头知识」直接相关）：
      ① 首次启动第 4 步的 `pnpm --filter @citybuddy/api prisma:seed` —— `apps/api` 里
      **没有这个脚本**，实测 **EXIT=1**（`ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL`），改为根脚本
      `pnpm db:seed`；② 「改了 shared 但类型没变」那节补上 0009a 之后的新语义
      （**api 读产物、admin/app 仍读源码**，附两种症状的对号表）。

- [x] 4.10 **（apply 阶段新增）修掉容器化引入的封面图直传回归**：compose 把 api 的
      `S3_ENDPOINT` 设成了 `http://minio:9000`（服务端必须用 compose 内部名），
      但**预签名 PUT 地址是交给宿主机上的浏览器去直传的** —— 它的 host 于是变成 `minio`，
      宿主机解析不了。
      **发现方式**：`pnpm --filter @citybuddy/api smoke` 打容器化的 api，
      跑到封面图直传那一步崩在 `TypeError: fetch failed / cause: getaddrinfo ENOTFOUND minio`
      （`smoke-discovery.mjs:412`，退出码 1）。**这是 0009a 的 compose 配置引入的回归** ——
      改之前 api 跑在宿主机上，`S3_ENDPOINT` 本来就是 `localhost:9000`，签出来的地址浏览器能直达。
      ⚠️ **不能靠"把返回 URL 里的 host 换掉"绕过**：S3 的 SigV4 预签名把 `Host`
      算进了 canonical request，改写 host 等于签名失效（403 `SignatureDoesNotMatch`）。
      也**不能**把 `S3_ENDPOINT` 直接改成 `localhost:9000` —— 那样 api 容器自己
      建桶 / 合规判定读回对象就连不上了。
      **修法（最小、加法式、默认零行为变化）**：新增配置 `S3_PRESIGN_ENDPOINT`
      （`app.s3PresignEndpoint`），`StorageService` 拆出 `buildClient(endpoint)` 与
      `s3ForPresign()`，只在 `getSignedUrl` 那一处改用它；
      **留空则退回 `s3()`** ⇒ 宿主机开发路径（两者都是 `localhost:9000`）行为**完全不变**。
      compose 给 api 注入 `S3_PRESIGN_ENDPOINT: http://localhost:9000`。
      ⚠️ **刻意不与既有的 `S3_PUBLIC_BASE_URL` 合并**：那是封面图的 **GET** 前缀、
      生产上通常指向 **CDN**，而预签名 **PUT** 必须打到对象存储本体（CDN 一般不接受 PUT）。
      这个区分已写进 `app.config.ts`、`docker-compose.yml` 与 `.env.example` 三处注释。
      **范围说明（如实交代）**：这动到了业务模块 `apps/api/src/modules/storage/`，
      而 spec 把本能力的边界划为「只管交付形态，不管业务行为」。判断依据是：
      ① 不改的话「一键启动整套系统 → 启动完成即可演示」这条 Requirement 是**假的**
      （发局传封面图当场失败）；② 改动是**纯加法且默认关闭**，未配置时字节级等价于改之前；
      ③ 它修的正是**本轮自己引入**的回归，不是顺手改业务。已同步更新
      `proposal.md` 的修订框、`design.md` 的 apply 新增风险表与 `infra/docker/README.md`。
      **验证（已实测）**：`pnpm --filter @citybuddy/api typecheck` EXIT=0、`lint` EXIT=0、
      storage 单测 **13 passed**；重建 api 镜像 EXIT=0，容器内
      `printenv` 确认 `S3_PRESIGN_ENDPOINT=http://localhost:9000` 而 `S3_ENDPOINT=http://minio:9000`；
      重跑 smoke **EXIT=0**，`uploadUrl` 的 host 已是 `http://localhost:9000/citybuddy/…`，
      且「文件直传对象存储成功（不经业务后端）— status=200」真的 PUT 成功了。

## 5. 共享包产物与 api 路径复位（design D4）

> ⚠️ 本组**独立成一个提交**，方便单独回滚（回滚路径见 design D4.4）。

- [x] 5.1 `packages/shared`：新增 `tsconfig.build.json`（`declaration: true`、`rootDir: src`、
      `outDir: dist`、排除 `test/`），`build` 从 `tsc --noEmit` 换成 `tsc -p tsconfig.build.json`。
      ⚠️ **`package.json` 的 `main`/`exports` 一律不动**（apply 阶段实测修正，
      见 design D4.1）：api 全仓是 `import type`、运行时不 require shared，
      改出口会白白牵动 admin 的 webpack、app 的 vite alias、api 的 jest 三条已绿的解析路径。
      `./contracts/*` 子路径出口同理**不删**（它指向源码，与现状一致；删它收益为零、风险非零）。
      ⚠️ **但 `types` 必须改**（`./src/index.ts` → `./dist/index.d.ts`）—— 这是 apply 阶段
      实测出来的：不改的话 5.2 的负向验证**根本测不出来**（见下）。
      **验证（已实测，且原验证项有两处写错、在此更正）**：- ~~`dist/index.js` 存在~~ → **不存在，也不该存在**。`tsconfig.build.json` 用的是
      `emitDeclarationOnly: true`，产物只有 `dist/index.d.ts`（718 B）+ `.d.ts.map` + `contracts/`。
      **不发 JS 是刻意的**：shared 是 `moduleResolution: bundler`，源码里是不带扩展名的
      相对导入，照发 ESM 在裸 Node 下必挂（`Cannot find module '.../contracts/common'`）；
      而没有任何消费方需要它的运行时 JS。这条理由已写进 `tsconfig.build.json` 的注释。- ~~`git diff --stat packages/shared/package.json` 输出为空~~ → **有改动，且必须有**：
      `types` 字段（如上）。`main` 与 `exports` **确实一个字节没动**（这才是原验证项想守的东西）。- `pnpm --filter @citybuddy/shared build` 退出码 0，`dist/index.d.ts` 非空。
- [x] 5.2 `apps/api/tsconfig.json`：`@citybuddy/shared` 的两条 `paths` 从 `…/src` 改指 `…/dist`
      （**不是删掉** —— api 的 `moduleResolution` 是 node10，不认 `exports`，
      保留 `paths` 才能确定性命中声明文件）；`rootDir` 从 `"../../"` 收回 `"./src"`；
      `include` 移除 `scripts/**/*`。
      ⚠️ **`prisma/**/*` 保留在 `include` 里**（原 tasks 说要一起移除，实现时证伪）：
      base 配置还要给 `tsc --noEmit` 与 ts-jest 用，seed / backfill 脚本是它们要检查的输入；
      而 `rootDir` 只写在 `tsconfig.build.json` 里，所以 base 留着 `prisma/**` 不会触发 TS6059。
      这条取舍的理由已写进 `apps/api/tsconfig.json:25-28` 的注释。
      **验证（已实测）**：删掉 `packages/shared/dist` + 清掉 `tsconfig.tsbuildinfo` 后
      `pnpm --filter @citybuddy/api typecheck` → **EXIT=1，39× `TS2307: Cannot find module
  '@citybuddy/shared'`**（证明它真在读产物）；重建 shared 后 typecheck 通过，
      输出里**没有** rootDir 冲突。
      ⚠️ **第一次做这个负向验证时得到了 EXIT=0 的假阴性** —— 因为 shared 的 `types` 还指着
      `./src/index.ts`，TS 的 `paths` 命不中时**回落到 node 解析**，悄悄读源码通过了。
      这正是 5.1 必须改 `types` 的原因；教训已记入 pitfalls 与 roadmap。
- [x] 5.3 ~~新增 `apps/api/tsconfig.scripts.json`（rootDir `scripts`、outDir `dist-scripts`）~~ →
      **实现时改走 design D4.2 的备选 (b)：把两个 TS 脚本移进 `src/scripts/`**。
      原因是硬约束：`generate-openapi.ts` 要 `import { AppModule } from '../src/app.module'`，
      而 AppModule 带 `emitDecoratorMetadata` 的装饰器 —— **它和 `src/` 本来就属于同一个编译单元**，
      给它单开一个 `rootDir: scripts` 的配置，就必须把 `src/**` 也纳进来，
      等于把 5.2 刚收回来的 rootDir 再顶破一次。
      落地：`git mv apps/api/scripts/{generate-openapi,load-env}.ts apps/api/src/scripts/`，
      import 改 `../src/app.module` → `../app.module`；三处 `../scripts/load-env` 引用
      （`prisma/seed.ts`、`backfill-phone.ts`、`backfill-emergency-contact.ts`）同步改
      `../src/scripts/load-env`；`tsconfig.build.json` 的 include 只留 `src/**/*`；
      「scripts 必须用编译产物跑（tsx 不支持 emitDecoratorMetadata）」那段注释**已搬进**
      `tsconfig.build.json`，没丢。`apps/api/scripts/` 下只剩 8 个直接用 node/tsx 跑的 `.mjs`。
      **验证（已实测）**：`pnpm --filter @citybuddy/api codegen` 退出码 0、生成 67 个类型，
      `git diff --exit-code openapi.json packages/api-client/src/generated` **无输出**（零漂移）。
- [x] 5.4 `apps/api/nest-cli.json` 的 `entryFile`：`"apps/api/src/main"` → `"main"`；
      `package.json` 的 `start` → `node dist/main.js`、`main` 保持 `dist/main.js`、
      `codegen` → ~~`dist-scripts/generate-openapi.js`~~ **`dist/scripts/generate-openapi.js`**
      （5.3 改了方案，产物随之落在 `dist/scripts/` 而不是独立的 `dist-scripts/`）。
      **验证（已实测）**：`pnpm --filter @citybuddy/api build` 后 `apps/api/dist/main.js`
      **存在（2266 B）**、`apps/api/dist/apps/` **不再存在**、
      `dist/scripts/{generate-openapi,load-env}.js` 均在；
      `node dist/main.js` 起得来 → `Nest application successfully started` +
      `CityBuddy API 已启动: http://localhost:3000/api/v1`。
      ⚠️ 顺手挖出并修掉一个**退出码 0 的空构建**：`tsBuildInfoFile` 原来在 `dist/` 之外，
      与 `deleteOutDir: true` 打架 —— 删掉 `dist` 重建时产物被清、陈旧 buildinfo 说「已是最新」，
      `nest build` 退出码 0 却一个字没产出。已移进 `dist/` 内并实测（删 dist 重建即恢复）。
- [x] 5.5 根 `package.json`：`typecheck` 与 `test` 前置
      `pnpm --filter @citybuddy/shared build &&`，堵住「改了契约忘了重建 → 单测静默测旧类型」。
      **验证（已实测）**：删掉 `packages/shared/dist` 后单独跑 api 的 typecheck →
      **EXIT=1、39× TS2307**（不是静默通过）；跑根 `pnpm typecheck` 则**自行恢复并全绿**
      （5 个包，EXIT=0），`pnpm test` 同构。
- [x] 5.6 新鲜度断言（spec「改了契约类型立刻可见」）：临时把 shared 里某个字段类型改掉，
      确认 api 侧**编译失败**，再改回来。
      **选的是 `MinActivityCapacity`**（`packages/shared/src/contracts/activity.ts:44`）——
      它是那条「编译期绑定」不变量的样板：`apps/api/src/common/constants/activity-capacity.ts`
      里写着 `export const MIN_ACTIVITY_CAPACITY: typeof MinActivityCapacity = 3;`。
      **验证（已实测，七步全跑）**：
      ① 把 shared 的 `3 as const` 改成 `4 as const`；
      ② `pnpm --filter @citybuddy/shared build` EXIT=0，产物里
      `export declare const MinActivityCapacity: 4`（**证明 api 读的是产物**，不是源码）；
      ③ `pnpm --filter @citybuddy/api typecheck` → **EXIT=1**，真实的编译错误是
      `src/common/constants/activity-capacity.ts(21,14): error TS2322: Type '3' is not assignable to type '4'.`
      —— **只此一条**，说明声明变化精确命中了那个编译期绑定，没有连带噪音；
      ④⑤ 改回 `3`、重建，`git diff --exit-code packages/shared/src/contracts/activity.ts`
      → **EXIT=0（已还原，无残留）**；
      ⑥ api typecheck 恢复 **EXIT=0**；⑦ 产物回到 `MinActivityCapacity: 3`。
- [x] 5.7 `apps/api/Dockerfile` 的 `CMD` 改 `dist/main.js`，并在 builder 阶段显式
      **先构建 shared 再构建 api**（`pnpm --filter @citybuddy/api build` 不会自动带依赖包）。
      落地写法（一行 RUN，三步顺序不可换）：
      `pnpm --filter @citybuddy/shared build && pnpm --filter @citybuddy/api exec prisma generate
  && pnpm --filter @citybuddy/api build`。
      另加 `ARG PRISMA_ENGINES_MIRROR` —— `prisma generate` 要从
      `binaries.prisma.sh`（**与 npm 不同的另一个 CDN**）下引擎，npm 换镜像救不了它。
      **验证（已实测）**：镜像重建退出码 **0**（973 MB）；容器起来 `/health` 就绪；
      `CMD` 指向的 `apps/api/dist/main.js` 确实存在。
- [x] 5.8 全量回归。**逐项实测结果（基线全部守住或超过）**：

      | 项                                        | 结果                                                          | 基线对照                          |
      | ----------------------------------------- | ------------------------------------------------------------- | --------------------------------- |
      | `pnpm typecheck`                          | **EXIT=0**，5 个包全 Done                                     | 持平                              |
      | `pnpm lint`                               | **EXIT=0**，7 个包全 Done（含 admin 的两个 B 端守卫脚本）     | 持平                              |
      | `pnpm test`                               | **EXIT=0**，`shared 115 + admin 45 + app 165 + api 621 = 946` | **946，逐项相符**                 |
      | `pnpm test:hooks`                         | **EXIT=0**，`9 通过，0 失败`                                  | 持平                              |
      | `pnpm test:e2e`                           | **EXIT=0**，`69 passed / 2 skipped`（7.9 分钟）               | **69 / 2 / 0 failed，逐项相符**   |
      | `pnpm --filter @citybuddy/api smoke`      | **EXIT=0**，全链路 OK                                         | 持平（但见下）                    |
      | `node scripts/spec-validate.mjs`          | 见 7.2                                                        | —                                 |

      ⚠️ **跑 e2e 前把手工实例全停了**（8GB 内存，交接单 §3）。停的时候发现
      **e2e 自己留下了一个孤儿 api 进程**（`node --enable-source-maps …\apps\api\dist\main`，
      pid 1356 占着 3000）—— 正是 `pitfalls.md` 2026-12-09 记的那个坑，已 `taskkill //T //F` 清掉。
      ⚠️ **smoke 这一项第一跑是 EXIT=1 的**，挂在封面图直传（`getaddrinfo ENOTFOUND minio`）——
      这是本轮 compose 配置引入的**真实回归**，已在 **4.10** 修掉并复测通过。
      复测是在**容器化的栈**上跑的（比基线的宿主开发路径更强），全链路 OK。
      ⚠️ **宿主开发路径另做了针对性验证**（不必重跑整套 smoke）：`S3_PRESIGN_ENDPOINT`
      **未设置**时，用 `API_PORT=3999 node apps/api/dist/main.js` 起一个临时实例，
      实测签出的 `uploadUrl` host **退回 `localhost:9000`**（= `S3_ENDPOINT`），
      与 0009a 之前**逐字节等价** ⇒ 4.10 对开发路径零回归。该实例已停。

- [x] 5.9 同步文档：`apps/api/tsconfig.json` 里那段解释 rootDir 的注释改写为「已复位」的说明；
      `apps/app/README.md:103,170` 的旧产物路径；`docs/plan/roadmap.md:310` 的待办销账；
      `docs/notes/pitfalls.md:154-167` 那条「留给 0009 的根本修法」补上**实测结论**。
      ⚠️ **原 tasks 里那句判断本身是错的，实测已更正**：它说
      「`emitDeclarationOnly` 单独并不成立 —— 只发声明不发 js，api 运行时 require 不到实现」。
      实测结论正相反 —— **api 运行时根本不 require shared**（全仓 `import type`，
      `grep require("@citybuddy/shared") dist/**/*.js` **零命中**），所以
      `emitDeclarationOnly` **单独就足以**让产物回到 `dist/main.js`，pitfalls:167 原来那句是对的。
      真正"不够"的是**可验证性**：不改 shared 的 `types`，「api 是否真读产物」测不出来
      （`paths` 命不中会静默回落 node 解析读源码，实测删掉 dist 后 typecheck 仍 EXIT=0）。
      补进去的实测结论含四件配套事项 + `tsBuildInfoFile` 那个附带挖出的坑。
      **验证（已完成）**：`grep -rn "dist/apps/api/src/main.js" apps docs/runbooks infra README.md`
      只剩**三处解释性提及**（`apps/api/Dockerfile:96`、`tsconfig.build.json:10`、
      `tsconfig.json:18`，都写着「0009a 之前是…」，是刻意保留的历史说明），
      `docs/handoff/**` 未动（那是快照）。

## 6. CI 镜像守卫（design D8）

- [x] 6.1 `.github/workflows/ci.yml` 新增 `images` job：matrix 四个镜像
      （api / ai-service / admin / h5）、`docker/setup-buildx-action` +
      `docker/build-push-action`、`push: false`、`tags: citybuddy/<name>:${{ github.sha }}`、
      `cache-from/to: type=gha`、**不写 `needs:`**（与既有 job 并行，不进关键路径）。
      另加 `fail-fast: false` —— 四个镜像互不相关，一个坏了不该取消另外三个的检查；
      缓存 `scope=${{ matrix.image }}` —— 不分 scope 四个矩阵分支会互相覆盖。
      **验证（已实测）**：YAML 用 `js-yaml` 解析通过，jobs = `node / python / spec / e2e / images`；
      matrix 四个 `file` 路径**逐一 `ls` 确认存在**；`push: false` 在位；无 `needs`。
      ⚠️ 一个有意思的旁证：`ci.yml` 里**早就有**一段注释说
      「不要写 `pnpm --filter @citybuddy/api prisma:generate`，apps/api 没有这个脚本，
      CI 挂了大半年就是这两行」—— 而 `apps/api/Dockerfile` 里**恰恰写着这一行**。
      知识在仓库里，但**没有任何自动检查会去构建镜像**，所以它没被应用到 Dockerfile 上。
      这正是本 job 的存在理由（已写进 ci.yml 的注释）。
- [x] 6.2 确认既有四个 job（node / python / spec / e2e）**一行未改** ——
      e2e 那条欠账已由 PR #8 实证销账，本轮不动它。
      **验证（已实测）**：`git diff --stat main -- .github/workflows/ci.yml` =
      **`50 insertions(+)`、0 deletions** —— 纯追加，既有四个 job 零改动。
      ⚠️ 顺带勘误一处本 tasks 与 runbook 之前的说法：`spec` job 跑的**只有**
      `node scripts/spec-validate.mjs`（项目自己的附加约定），**不含** `openspec validate`；
      `node` job 也**不做** OpenAPI 漂移检查。`docs/runbooks/local-dev.md` 的 CI 表已按实况改正。
      ⚠️ **「ci.yml 一行未改」不等于「既有 job 不会被本轮改动弄坏」—— 实测就被弄坏了一个**：
      D4 让 api 的类型来自 `packages/shared/dist`，而 e2e job 通过 Playwright 的 `webServer`
      直接起 `pnpm --filter @citybuddy/api dev`，**绕过了前置构建 shared 的根脚本** ⇒
      39× `TS2307`。修法**不在 ci.yml**（那只能修好 CI 这一个入口），而是下沉到
      `apps/api/package.json`：新增 `ensure:shared`，让 api 的
      `dev`/`build`/`typecheck`/`test`/`test:watch`/`test:cov`/`test:e2e`/`codegen`
      全部以它开头。详见 6.3 与 design D4.3 的补充记录。
      ⇒ 本条的**结论仍然成立**（ci.yml 的既有四个 job 确实一行未改），
      但"不动它"的前提被打破了：**别的文件里的改动可以隔着两层把既有 job 打红**。
- [x] 6.3 push 分支并实测 CI 全绿 —— 这是「CI 流水线绿」验收的**唯一有效证据**，
      不接受「本地看着没问题」。**验证**：贴出 CI run 的结论（五个 job 全绿）与链接。
      **第一次 run（`c4dbf0f`，run id `50060353290`，7m25s）：8 个 job 里 7 绿 1 红。**

      | job                    | 结论        |
      | ---------------------- | ----------- |
      | OpenSpec lint          | ✅ success  |
      | Python (ruff/mypy/pytest) | ✅ success |
      | Node (lint/typecheck/test) | ✅ success |
      | **Image (api)**        | ✅ success  |
      | **Image (ai-service)** | ✅ success  |
      | **Image (admin)**      | ✅ success  |
      | **Image (h5)**         | ✅ success  |
      | E2E (Playwright)       | ❌ failure  |

      ⇒ **本轮新增的四个 `images` job 首次运行就全绿**（这是 D8 的直接验收：
      四个 Dockerfile 在 GitHub runner 上、用官方源、从 `actions/checkout` 的**纯净树**
      冷构建全部成功）。红的是**既有的** e2e job：39× `TS2307: Cannot find module
      '@citybuddy/shared'` —— 根因是 D4 之后 api 的类型来自 `packages/shared/dist`，
      而 e2e job 通过 Playwright 的 `webServer` 直接起 `pnpm --filter @citybuddy/api dev`，
      **绕过了前置构建 shared 的根脚本**。修法见 6.2 与 design D4.3（下沉到 api 自己的脚本）。
      ⚠️ 这条正是「不接受本地看着没问题」的价值证明：本地 `pnpm test:e2e` 是
      **69 passed / 2 skipped / EXIT=0** 的，因为本地 `packages/shared/dist` 早就存在
      （gitignore 的产物）；只有干净工作区才复现得出来。

      **第二次 run（`ec1a787`，run id `50064412834`）：✅ 全绿。**
      <https://github.com/13615817501/citybuddy/actions/runs/50064412834>
      13:30:41Z → 13:38:22Z（**7m41s**），`conclusion: success`，**8 个 job 逐项 success**：
      `Image (api)` · `Image (ai-service)` · `Image (admin)` · `Image (h5)` ·
      `Node (lint / typecheck / test)` · `Python (ruff / mypy / pytest)` ·
      `OpenSpec lint` · `E2E (Playwright)`。
      ⇒ roadmap 第 16 行「CI 流水线绿」这条验收**达成**，且 `images` job 加进去之后
      总时长仍是 7m41s（与 PR #8 的量级相同）—— 四个镜像构建**并行且不进关键路径**，
      实测没有拉长流水线（关键路径仍是 e2e）。

- [x] 6.4 如实记录守卫边界：CI 只验证「镜像**构建**成功」，**不**验证「容器能启动」
      （那需要在 CI 里起 compose 全栈，与 e2e job 职责重叠且时长不可控）。
      **验证（已完成）**：边界写在**两处** ——
      ① `docs/runbooks/local-dev.md` 新增「CI 守卫的边界」小节（五个 job 各管什么的对照表 +
      「镜像能跑」必须本地实测的明确判定）；② `ci.yml` 里 `images` job 自己的注释块
      （读 workflow 的人当场就能看到边界，不用去翻 runbook）。
      对应 spec 的「构建出的镜像真能启动」场景已标注为**本地实测覆盖、CI 不覆盖**。

## 7. 集成验证与收尾

- [x] 7.1 从零演练一遍「面试官路径」：`git clone`（或全新目录）→ 照
      `docs/runbooks/local-dev.md` 一字不差地操作 → 打开 C 端与 B 端。
      **做法**：`git clone --branch feat/0009a-delivery --single-branch . .tmp/fresh-clone`
      （`.tmp/` 已被 gitignore）。实测该检出**工作区仅 15 MB**，且
      `node_modules` / `apps/api/dist` / `apps/admin/.next` / `apps/ai-service/.venv` /
      `packages/shared/dist` **五个都不存在** —— 是真正的干净前提。
      **逐项验证结果**：

      | 检查项                                                          | 结果                                                                                                       |
      | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
      | 文档里出现的 12 条 pnpm 脚本是否都真实存在                       | ✅ 全部命中（`db:generate` `db:migrate` `db:seed` `dev` `dev:app` `dev:ai` `typecheck` `lint` `test` `test:e2e` `test:hooks` `codegen`） |
      | `apps/app` 是否真的没有裸 `dev`（我改文档的依据）                | ✅ `dev:h5, dev:mp-weixin, dev:app`，`"dev" in scripts` → **false**                                            |
      | compose 用 `:?` 强制的变量，`.env.example` 里是否都有            | ✅ `JWT_SECRET`、`PHONE_ENCRYPTION_KEY` 两项都在                                                              |
      | 干净检出 + 只给两个必需变量 → compose 能否解析                   | ✅ `--profile full` = **9 个服务**，默认 profile = **4 个**                                                    |
      | 三个依赖源的默认值是否都是官方源                                 | ✅ `NPM_REGISTRY=npmjs`、`PIP_INDEX_URL=pypi.org`、`PRISMA_ENGINES_MIRROR=""`；`S3_PRESIGN_ENDPOINT` 正确注入 `http://localhost:9000` |
      | 四个镜像能否从**纯净工作区**构建                                 | ✅ **由 CI 证明**（`actions/checkout` 是比本地 clone 更干净的树，四个 `Image (*)` job 全 success，见 6.3）      |

      **演练中发现并当场修掉的三处「照着做会卡」**：
      1. `pnpm --filter @citybuddy/api prisma:seed`（runbook 首次启动第 4 步）—— **脚本不存在**，
         实测 EXIT=1；改为根脚本 `pnpm db:seed`。
      2. 「`pnpm dev` 并行启动所有 Node 服务」—— **不含 C 端 H5**（`apps/app` 无 `dev` 脚本，
         pnpm 静默跳过），三处文档（`README.md` ×2、`CLAUDE.md`、runbook）全部改正，
         并写明要三个终端。
      3. ⚠️ **`.env.example` 里 `JWT_SECRET` 是个 33 字符的占位串**
         （`replace-with-a-long-random-string`）—— compose 的 `${JWT_SECRET:?…}` 与
         envSchema 的 `min(16)` **两道闸都拦不住它**（非空、且够长），照着
         `cp .env.example .env` 做的人会带着一个**已提交进仓库的公开密钥**把服务跑起来，
         两道闸全绿。已把它与同样问题的 `JWT_REFRESH_SECRET` **改为留空**，
         并在注释里给出生成命令。实测：两项留空时 `compose config` **EXIT=1 并指名变量**；
         按注释生成后 **EXIT=0**。
         ⚠️ 顺带查实 **`JWT_REFRESH_SECRET` 全仓无人读取**（`grep` 零命中，
         refresh token 实际用 `JWT_SECRET` 签）—— 已在 `.env.example` 里注明
         「填不填都不影响行为，别以为填了就更安全」，**没有删它**（分开 access/refresh
         密钥将来是对的，但那是独立改动）。
      **没做的那一半（如实交代）**：**没有**在干净检出里真跑一次
      `docker compose --profile full up -d --build`。理由是它需要约 15 分钟冷构建，
      而"干净树能否构建"已由 CI 的四个 `Image (*)` job 在**更干净**的
      `actions/checkout` 树上证明；"空卷能否一键起并演示"已由 4.4 的
      独立 compose project（全新卷）端到端证明。两者的交集没有被单独再跑一遍。
      ⚠️ 另：`.env` **不能由我写**（`guard-boundaries` 拦 `.env`，这是对的），
      所以演练用 shell 环境变量代替 `.env` 提供必需项 —— 对 compose 的插值行为等价。

- [x] 7.2 `openspec validate 0009a-delivery --type change` 通过；
      `node scripts/spec-validate.mjs` 通过。
      **验证（已实测）**：`openspec validate 0009a-delivery --type change --strict` →
      **EXIT=0，`Change '0009a-delivery' is valid`**；
      `openspec validate --all --strict` → **`Totals: 14 passed, 0 failed (14 items)`**；
      `node scripts/spec-validate.mjs` → **EXIT=0，`OpenSpec 校验：1 个 change，13 份规格 / ✅ 全部通过`**。
      ⚠️ 中途被抓到一次并修掉：`--strict` 报
      `Task "3.8" is under group 4, but its leading number points to group 3`
      （我把 apply 阶段新增的那条编号成 3.8 却放在第 4 组下）⇒ 重编号为 **4.10**
      并同步修掉 `design.md` / `proposal.md` / 本文件里的 4 处交叉引用。**这是项目自己的
      校验器发挥作用的实例** —— 编号与分组不一致这种"看着无害"的错，它会拦。
- [x] 7.3 更新 `docs/plan/roadmap.md` 第 16 行（`0009a-delivery`）的状态为已实现，
      并按该表既有风格写清四条验收各自的实测结论（含**未达成的**，如实写）。
      **已完成**：第 80 行（表内编号 16）改为 ✅，四条验收逐条给实测数字；
      **未达成的如实写明** ——「覆盖」列里的**「线上可访问」没做**（用户 2026-12-13 拍板
      只做四条本地可验证项；`infra/k8s/` 仍是 README 状态），另附 6 条 Action Item 的索引
      指向 `qa-report.md`。风格对齐既有已完成行（如第 11 行 `0010a`：✅ + 日期 + 实测细节 + ⚠️ 追加）。
      ⚠️ **原验证方法「`pnpm plan` 的输出反映新状态」不可达成 —— 是脚本的缺陷，不是 roadmap 写错**：
      `scripts/plan-status.mjs` ①只解析**第一个** `| # | 模块 |` 表（读到第一个非 `|` 行且
      `rows.length > 0` 就 `break`），②要求每行 **≥7 个单元格**（`if (cells.length < 7) continue`）。
      而 ③「交付与作品集」表只有 **6 列**（`# / 模块 / change / 覆盖 / 人日 / 可归档最低条件`），
      且在第一个表之后 ⇒ **0009a 与 0009b 结构上就不可能被它列出**。
      实测 `pnpm plan` 输出 11 行（编号 1–11）并声称「▶ 全部模块已归档」，
      而 0009a 明明在进行中 ⇒ **该脚本现在会对本模块给出错误结论**。
      **本轮没修它**：修法要先决定"6 列表怎么塞进 7 列的渲染"或"统一两张表的列"，
      那是 roadmap 文档结构的设计选择，且 `0009b-portfolio-docs` 本来就要重写 roadmap 与 README
      —— 已记为 **P2 Action Item**（`qa-report.md` 第 2 条），归给 0009b。
      替代验证：直接读 roadmap 第 80 行确认状态与四条结论已落盘（`grep -n "0009a-delivery" docs/plan/roadmap.md`）。
- [x] 7.4 归档前自测（`harness/conventions/pre-archive-qa.md`）：按该文件的格式出自测报告，
      四条验收逐条给「通过 / 未通过 / 未运行」，不得声称「应该能过」。
      **验证（已完成）**：报告落在 **`openspec/changes/0009a-delivery/qa-report.md`**，
      含五节：① roadmap 四条验收逐条判定（**四条全部 ✅ 通过**，每条附实测数字与 CI 链接）；
      ② spec delta 的 **21 条 Scenario 逐条**给 ✅/⚠️ 与依据；③ 🛡️ 盲区 6 条；
      ④ Action Items **P0 为空** + P1×1（已闭环）/ P2×3 / P3×3；⑤ 结论。
      **遵守了该约定的三条硬约束**：没建任何临时测试文件（唯一临时物是 gitignore 的
      `.tmp/fresh-clone`，用于 7.1）、没改任何既有测试的标题或断言、
      唯一一次"改代码让检查通过"改的是**业务侧脚本**（`apps/api/package.json`）而非测试。
      ⚠️ **不自行归档** —— 按既定约定（先让用户看效果点头，再 archive）。
      报告里也把这条写成了显式前置条件。

## Workflow follow-up

- 用户确认效果后再 `/opsx:archive 0009a-delivery`（**归档要等用户明确发话**，不自行归档）。
- 归档后 push 分支 → 开 PR → CI 绿 → merge（**不 squash**，与 PR #8 同口径）。
- 写收尾交接单到 `docs/handoff/`，并给出下一会话开场白（下一个模块是 `0011` B 端 UI 补全，
  已建档在本地分支 `feat/0011-b-end-ui-completion`）。
