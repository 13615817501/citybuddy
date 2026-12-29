# 本地开发手册

## 前置

| 工具    | 版本         | 检查               |
| ------- | ------------ | ------------------ |
| Node.js | ≥ 22         | `node -v`          |
| pnpm    | ≥ 10         | `pnpm -v`          |
| Python  | 3.12         | `python --version` |
| uv      | 最新         | `uv --version`     |
| Docker  | 任意近期版本 | `docker --version` |

## 首次启动

```bash
# 1. 依赖
pnpm install
cd apps/ai-service && uv sync --all-extras && cd ../..

# 2. 环境变量
cp .env.example .env
# 编辑 .env：至少填 DATABASE_URL / DIRECT_URL / JWT_SECRET / AI_SERVICE_API_KEY
#            以及 PHONE_ENCRYPTION_KEY（手机号加密主密钥，缺失则 API 启动即失败）
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"

# 3. 基础设施
docker compose up -d
docker compose ps   # 等 postgres / redis 变成 healthy

# 4. 数据库
pnpm db:generate
pnpm db:migrate
pnpm db:seed          # ⚠️ 不是 `pnpm --filter @citybuddy/api prisma:seed`
                      #    apps/api 里没有这个脚本，那么写实测 EXIT=1

# 5. 起服务
pnpm dev          # 并行起 **api(3000) + admin(3001) + C 端 H5(5173)**
pnpm dev:ai       # AI 服务(8765) —— **另开一个终端**（Python 项目，不在 pnpm workspace）
```

> ✅ **`pnpm dev` 现在起 C 端 H5**（2026-12-18 实测，0011）：`apps/app` 补了裸 `dev`
> 脚本（= `dev:h5`，uni-app 的平台默认定案为 **H5**），根 `dev` 改成**显式列三个服务**
> （`--filter @citybuddy/api --filter @citybuddy/admin --filter @citybuddy/app`），
> 并加了机械守卫 `scripts/check-dev-scripts.mjs`（接入根 `pnpm lint`）。
>
> ⚠️ **为什么要守卫**：pnpm 对「没有该脚本的包」是**静默跳过、退出码 0** ——
> 根 `dev` 少起一个服务时**没有任何报错**，症状只是「5173 上没人监听」。
> 此前就是这个状况：`apps/app` 只有 `dev:h5` / `dev:mp-weixin` / `dev:app`，
> 而根 `dev` 用 `--filter "./apps/*"` 的通配写法 ⇒ **C 端从来没被 `pnpm dev` 起过**，
> 而 CI 全绿、本地「也全绿」（因为大家都是手动跑 `pnpm dev:app`）。
>
> **要三个前端服务都在，现在只需要 `pnpm dev` + `pnpm dev:ai` 两个终端**
> （AI 服务是 Python 项目，不在 pnpm workspace 里，`pnpm dev` 起不了它）。
> 嫌麻烦就用下面的容器化路径 —— 那条真的是一个终端一条命令。

> **不想在宿主机装 Node / pnpm / uv？** 上面第 1、2、5 步可以整体换成一条
> `docker compose --profile full up -d --build`（第 3、4 步由 compose 的 `db-init` 服务代劳）。
> 见下一节「一键起整套」。两条路径**二选一**，同时跑会抢端口。

## 一键起整套（容器化，演示用）

不想装 Node / pnpm / uv，或者要给面试官现场演示「一条命令跑起来」时用这条路径 ——
四个应用全部跑在容器里，**不需要**在宿主机装任何运行时（只要 Docker）。

```bash
cp .env.example .env      # 必须填 JWT_SECRET 与 PHONE_ENCRYPTION_KEY —— 两项在
                          # .env.example 里**刻意留空**，缺一个 compose 就退出码 1 并指名变量
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"  # → JWT_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"     # → PHONE_ENCRYPTION_KEY
docker compose --profile full up -d --build
docker compose ps         # 期望：8 个容器，cb-db-init 是 exited (0)，其余 running (healthy)
```

起来之后的入口（**宿主机地址**）：

| 入口      | 地址                           | 实测                             |
| --------- | ------------------------------ | -------------------------------- |
| C 端 H5   | http://localhost:5173          | HTTP 200                         |
| B 端后台  | http://localhost:3001/login    | HTTP 200，`✓ Ready in 263ms`     |
| 业务后端  | http://localhost:3000/api/v1   | `/health` 返回 `{"status":"ok"}` |
| AI 微服务 | http://localhost:8765          | `/health` 就绪                   |
| Swagger   | http://localhost:3000/api/docs | —                                |

数据库迁移与种子数据由一次性的 **`db-init`** 服务做（`prisma migrate deploy` → `seed.ts`），
它跑完就退出。**`cb-db-init` 是 `exited (0)` 才算成功**，`api` 与 `admin` 靠
`depends_on: service_completed_successfully` 等它。重复 `up -d` 不会让数据翻倍
（seed 全是 `upsert`，实测连跑两次计数不变）。

⚠️ **与日常开发流二选一，不要同时跑** —— 两条路径抢同一批端口
（3000 / 3001 / 5173 / 8765）：

| 路径                                          | 起什么                                                      | 用什么时候                        |
| --------------------------------------------- | ----------------------------------------------------------- | --------------------------------- |
| `docker compose up -d`                        | **只起 4 个基础设施**（postgres / redis / minio / mailhog） | 日常开发，应用在宿主机 `pnpm dev` |
| `docker compose --profile full up -d --build` | 上述 4 个 **+ 4 个应用 + db-init**（共 9 个服务）           | 演示、验镜像、干净环境复现        |

不带 `--profile full` 时 compose **只认得那 4 个基础设施**，行为与 0009a 之前完全一致
（四个应用服务都挂在 `profiles: ["full"]` 下）。

停：`docker compose --profile full down`（**保留数据卷**）；
`down -v` 会**删掉数据库**，下次 up 重新迁移 + 种子。

### 内存与构建时间（8GB 机器实测）

- 整套 8 个容器常驻内存合计约 **404 MB**（h5 7.9 / admin 41 / api 81 / ai-service 65 /
  postgres 71 / minio 116 / redis 15 / mailhog 5.6 MB），比 `pnpm dev`
  （4 个 watch 进程 + 按需编译）省得多，Docker Desktop 分到的 3.7 GB 用不到零头。
- 冷缓存构建：admin 约 5 分钟、api 约 2 分 16 秒、ai-service 依赖安装 **7.9 秒**、h5 最快。
  详细数字与镜像体积见 [`infra/docker/README.md`](../../infra/docker/README.md#本机构建实测)。

### 容器内的地址 ≠ 宿主机的地址

这是这条路径**唯一**容易踩的认知坑：同一个服务，在容器里和在宿主机上是两个地址。

| 变量                  | 值                                | 受众                                   |
| --------------------- | --------------------------------- | -------------------------------------- |
| `DATABASE_URL`        | `postgres://…@postgres:5432/…`    | api 容器 → postgres 容器（**服务名**） |
| `S3_ENDPOINT`         | `http://minio:9000`               | api 容器 → minio 容器                  |
| `S3_PRESIGN_ENDPOINT` | `http://localhost:9000`           | **浏览器**（拿预签名 URL 去 PUT 直传） |
| `S3_PUBLIC_BASE_URL`  | `http://localhost:9000/citybuddy` | **浏览器**（拼封面图 GET 地址）        |
| `AI_SERVICE_URL`      | `http://ai-service:8765`          | api 容器 → ai-service 容器             |
| `API_URL`（admin）    | `http://api:3000/api/v1`          | admin 的 **Node 进程**在服务端 fetch   |
| `NEXT_PUBLIC_API_URL` | `http://localhost:3000/api/v1`    | **浏览器**（构建时被内联进 bundle）    |

⚠️ 三个 `S3_*` **受众各不相同、不能互相顶替**：`S3_ENDPOINT` 写成 `localhost` 的话
api 容器自己连不上对象存储；`S3_PRESIGN_ENDPOINT` 不设（或跟着写成 `minio`）的话
封面图直传会报 `getaddrinfo ENOTFOUND minio`（预签名地址是**给浏览器**的）；
`S3_PUBLIC_BASE_URL` 写成服务名的话页面上一张图都加载不出来。
⚠️ `NEXT_PUBLIC_*` 是 **build 时内联**的，容器里改环境变量无效 —— admin 的服务端请求
必须走 `API_URL`（`apps/admin/src/lib/api.ts` 优先读它）。
⚠️ C 端 H5 **不设** `VITE_API_BASE_URL`：它走相对路径 `/api/...`，由镜像内的 nginx
反代到 `http://api:3000` —— 同源，不触发 CORS。所以 H5 的接口地址是**运行时**由
`API_UPSTREAM` 决定的，不是构建时。

### ⚠️ `localhost` 只对同一台机器上的浏览器有效（手机演示必看）

上表里所有 `localhost` 的地址，**只有跑在这台宿主机上的浏览器能用**。
拿手机连同一个 WiFi 扫码看演示、或让同事从另一台机器访问时，它们拿到的
`http://localhost:9000/...` 指向的是**它们自己** —— 症状是：

| 现象                             | 坏在哪个变量                                       |
| -------------------------------- | -------------------------------------------------- |
| 发局时选完封面图，上传转圈后失败 | `S3_PRESIGN_ENDPOINT`（预签名 PUT 地址不可达）     |
| 页面能打开，但**封面图全是裂图** | `S3_PUBLIC_BASE_URL`（GET 前缀不可达）             |
| B 端页面能打开但登录后接口全挂   | `NEXT_PUBLIC_API_URL`（**build 时内联**进 bundle） |
| C 端 H5 正常                     | 它走相对路径 + nginx 反代，**不受影响**            |

要给别的设备访问，三个变量都换成**宿主机的局域网 IP 或域名**：

```bash
S3_PRESIGN_ENDPOINT=http://192.168.1.20:9000
S3_PUBLIC_BASE_URL=http://192.168.1.20:9000/citybuddy
NEXT_PUBLIC_API_URL=http://192.168.1.20:3000/api/v1
```

⚠️ 三个坑：

1. **`NEXT_PUBLIC_API_URL` 改完必须重新构建 admin 镜像** —— 它是 build 时内联的，
   容器里改环境变量无效（`docker compose --profile full up -d --build admin`）。
2. **预签名地址的 host 参与 SigV4 签名**，所以换了 IP 就得**重新签发**，
   旧地址会 403 `SignatureDoesNotMatch`；不能签发完再改 host。
3. **`API_CORS_ORIGINS` 也要带上新的源**（`.env` 里现在只有三个 localhost 源），
   否则浏览器会拦跨源请求。

查本机局域网 IP：Windows `ipconfig`（看「无线局域网适配器」的 IPv4）·
macOS `ipconfig getifaddr en0` · Linux `hostname -I`。

> **C 端 H5 是唯一不需要改的** —— 它的所有请求都是同源的相对路径 `/api/...`，
> 由镜像内的 nginx 反代到 `api:3000`。这也是当初刻意**不设** `VITE_API_BASE_URL` 的收益。

### 依赖源不可达时

镜像构建要联网拉依赖，**三个源各自独立**（npm / Prisma 引擎 CDN / PyPI）。
默认都是官方源；本地网络到官方源不可达时，在 `.env` 里覆盖（`build.args` 会透传）：

```bash
NPM_REGISTRY=https://registry.npmmirror.com
PRISMA_ENGINES_MIRROR=https://registry.npmmirror.com/-/binary/prisma
PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple/
```

不改的后果不是「失败」而是「慢到离谱」：实测同一个 admin 镜像，`pnpm install`
走 npmmirror **156 秒**、走 npmjs **3131 秒（52 分钟）**。
原理与更多坑见 [`infra/docker/README.md`](../../infra/docker/README.md#依赖源三个都可外部覆盖)。

## CI 守卫的边界（哪些事 CI 管，哪些不管）

| job      | 管什么                                                                                             |
| -------- | -------------------------------------------------------------------------------------------------- |
| `node`   | `db:generate` + `db:deploy`（起测试库）→ `lint` → `typecheck` → `test` → `test:hooks`              |
| `python` | ai-service 的 `ruff check` / `ruff format --check` / `mypy` / `pytest`                             |
| `spec`   | `node scripts/spec-validate.mjs`（项目自己的附加约定；**不含** `openspec validate`，那条要本地跑） |
| `e2e`    | Playwright 端到端（自己 `db:deploy` + `db:seed`，自己起 webServer）                                |
| `images` | **四个镜像能否构建成功**（`push: false`，`needs: []` → 与其余 job 并行）                           |

⚠️ **`images` job 只验证「构建成功」，不验证「容器能启动」** ——
后者要在 CI 里起 compose 全栈，与 `e2e` job 职责重叠且时长不可控。
所以 spec 里「构建出的镜像真能启动」那个场景是**本地实测覆盖、CI 不覆盖**：
判定「镜像能跑」要照上面「一键起整套」那节在本机跑一遍，不能只看 CI 绿。

⚠️ `openspec validate --all --strict` **不在 CI 里**，归档前要本地跑（见
`harness/conventions/pre-archive-qa.md`）。

## 服务地址

| 服务        | 地址                                                           |
| ----------- | -------------------------------------------------------------- |
| 业务后端    | http://localhost:3000/api/v1                                   |
| Swagger     | http://localhost:3000/api/docs                                 |
| AI 微服务   | http://localhost:8765                                          |
| AI 文档     | http://localhost:8765/docs                                     |
| C 端 (H5)   | http://localhost:5173                                          |
| B 端后台    | http://localhost:3001                                          |
| S3 对象存储 | http://localhost:9000 （凭证 testkey / testsecret，见 `.env`） |
| MailHog     | http://localhost:8025                                          |

## 匹配接口（AI 找局）相关配置

| 变量                             | 默认值 | 作用                                                                                   |
| -------------------------------- | ------ | -------------------------------------------------------------------------------------- |
| `DEFAULT_CITY_CODE`              | 310000 | **产品默认城市**（GB/T 2260）。用户没有常住城市时的回落值；也是 B 端调试台试跑用的城市 |
| `DISCOVERY_COLD_START_THRESHOLD` | 5      | 候选少于这个数时启用「官方活动与高信用分优先」的冷启动排序                             |
| `DISCOVERY_RATE_LIMIT_MAX`       | 10     | 单用户在窗口内的匹配请求上限；超限走条件筛选并在响应里标 `degraded=true`               |
| `DISCOVERY_RATE_LIMIT_WINDOW_MS` | 60000  | 限流窗口（毫秒），按滑动窗口计数                                                       |

**限流在开发环境不生效**（`NODE_ENV !== production` 时豁免），运营号（`operator` / `admin`）也不受限 ——
否则本地演示与 B 端调试台每换一个种子活动就要等窗口滚动。要在本地验证限流行为，
把 `NODE_ENV` 设成 `production` 再打接口。

### 支持哪些城市（0012 起是两城）

| 城市 | 编码     | 区域数 |
| ---- | -------- | ------ |
| 上海 | `310000` | 16     |
| 杭州 | `330100` | 13     |

字典的唯一事实源是 `apps/api/src/common/geo/districts.ts`（**表驱动**：加城市 = 加一段数据）。
前端**不复制**这份字典，一律走 `GET /geo/districts`（可用 `?cityCode=330100` 只取一座城）。

⚠️ **改 `DEFAULT_CITY_CODE` 不会把存量用户搬到新城市** ——
建号时写入的 `User.homeCityCode` **优先于**这个默认值，
所以它只影响「没填常住城市」的用户（含匿名调用与 B 端调试台试跑）。
⚠️ **不做跨城匹配**：结构过滤的城市维度是**必选**的，
上海用户看不到杭州的活动，反之亦然。C 端广场页有**城市筛选**可以主动切换查看，
但报名仍受城市约束。

⚠️ **演示杭州要先有杭州的活动**：`pnpm db:seed` 会灌 5 条杭州种子活动
（滨江羽毛球 / 滨江夜跑 / 西湖咖啡探店 / 余杭径山徒步 / 拱墅运河边桌游）。
**区名白名单来自「库里有活动的区」**（不是字典全集）——
所以某座城市一条活动都没有时，该城的匹配**只按城市过滤、拿不到区粒度**。
这是**正确**行为（库里没有该市的区，再细分也没意义），不是 bug。

### 种子封面资产（0014）

种子活动**有封面**，而且封面**随代码入库**（`seed-assets/`）——
clone 之后不需要手工补图。

```bash
pnpm db:seed:covers                                   # 装配（幂等，可反复跑）
pnpm --filter @citybuddy/api exec tsx scripts/verify-seed-covers.ts   # 校验：库里有 cover_key 且对象可读
```

- **容器路径**：`db-init` 在 `seed.ts` 之后自动跑一遍装配
  （`docker compose --profile full up -d --build` 就够了，不用手动执行）。
- **宿主机路径**：跑完 `pnpm db:seed` 后手动 `pnpm db:seed:covers`。

⚠️ **三个 `S3_*` 地址的受众各不相同**，装配脚本用的是**服务端**那个
（`S3_ENDPOINT`，容器内是 `http://minio:9000`、宿主机是 `http://localhost:9000`）；
公开地址（`S3_PUBLIC_BASE_URL`）是**浏览器**用来 GET 封面的，
**库里只存对象 key，地址是读时现算的** ⇒ 换域名 / 上 CDN 不用重跑 seed。
⚠️ **不要改写 URL 里的 host 来"绕过"签名** —— SigV4 把 host 算进签名，改了就是 403
（见 [`docs/notes/pitfalls.md`](../notes/pitfalls.md) 2026-12-13 那条）。

⚠️ **装配是「非致命」的一步**：对象存储不可用时它会**告警并以非零退出**，
但**不挡整套系统启动** —— 页面上缺失的封面会落到设计系统内的渐变占位图
（不留白、不出现破图图标）。

⚠️ **装配脚本只更新、不新建、不删行**：目标活动在库里不存在时**跳过并告警**；
把某个种子条目从 `seed.ts` 里删掉再重跑，**库里的行仍然在**
（与下面「seed 是 upsert」那条一致）。

图片是**脚本生成的抽象几何构图**（`scripts/generate-seed-covers.mjs`，零依赖）——
无真人、无二维码、无引流内容，也没有第三方版权。
`scripts/check-seed-assets.mjs`（挂在 `pnpm lint` 上）会机械校验资产与清单是否自洽。

### ⚠️ 回滚 0012 时：删 seed 条目**不会**删库里的行

seed 全程是 `upsert`（有则更新、无则插入），**只处理 seed 文件里列出的 id**。
所以「把 5 条杭州活动从 `seed.ts` 里删掉再重跑」**不会**清掉库里已有的杭州活动。

要清就手动执行（**只碰演示库，别写成 migration** —— 迁移会在生产库上跑）：

```sql
delete from activities where city_code = '330100';
```

详见 [`docs/notes/pitfalls.md`](../notes/pitfalls.md) 2026-12-19「seed 是 upsert」那条。

### `degraded: true` **不等于** AI 服务挂了（演示前必读）

响应里的 `degraded` 标记有**两个完全不同的来源**，很容易误判成"AI 服务没起来"：

| 来源                                   | 怎么区分                                                                                                                                                  | 是不是故障                   |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| **AI 服务真的不可达**（没起 / 端口错） | `curl http://localhost:8765/health` 打不通；api 日志里是连接错误                                                                                          | 是 —— 去查 `AI_SERVICE_URL`  |
| **AI 在线，但这一次没给出可用结果**    | `/health` 通、ai-service 日志里有 `POST …/chat/completions "HTTP/1.1 200 OK"`，但同时有 `ai.intent.degraded error='模型未返回 extract_intent 结构化结果'` | **不是** —— 是既有的降级设计 |

第二种是 2026-12-13 实测到的真实现场，链路是这样的：

1. 模型**返回了 200**，但正文里没有 `extract_intent` 要求的结构化结果 ⇒
   ai-service 记 `ai.intent.degraded`，意图退回**规则版**（`ai.intent.rules categories=[]`）；
2. 那一轮模型往返花了约 **14 秒**，而 api 侧的**单请求时间预算是 5 秒** ⇒
   api 记 `aborted due to timeout`；
3. 预算耗尽后，`ai-service.client.ts:72-76` 会**短路掉后面的 embedding 调用**
   （日志：`预算已用尽`）⇒ 稠密通道缺席；
4. 于是 `degraded: true`、`reasons` 里同时出现 `intent` / `embedding` / `reason`。

⚠️ **那个 5 秒是"单次请求的时间预算"，不是配置错误、也不是 Redis 连不上** ——
它是刻意设的：找局是同步交互，等 14 秒不如先给条件筛选的结果。
空结果时那句「暂时没有满足条件的活动，要不要自己发起一个？」是**规格要求的引导文案**，
不是"数据没返回"。

**演示前建议预热**：冷启动后的第一次匹配最容易超预算（模型侧要建连、可能还要加载）。
提前用 B 端 `/ai-debug` 调试台或 C 端找局页**跑一两次**，把链路焐热，
再开始演示 —— 否则第一次点下去看到 `degraded` 会误判成"AI 没接通"。
要判断 AI 到底通不通，**看 `/health` 与 ai-service 的日志**，不要只看 `degraded` 标记。

⚠️ 这条是**既有行为，不是 0009a 引入的**，本轮未修（修它属于检索/AI 行为，
归 `ai-prompt-change`：要么让 `extract_intent` 的结构化输出更稳，要么调整预算与
通道的降级顺序）。

## 登录与账号相关配置

| 变量                    | 默认值 | 作用                                                                                      |
| ----------------------- | ------ | ----------------------------------------------------------------------------------------- |
| `PHONE_ENCRYPTION_KEY`  | 无     | 手机号加密主密钥（base64，解码后 ≥ 32 字节）。**必填 —— 缺失时 API 启动即失败**           |
| `WECHAT_APP_ID`         | 空     | 微信小程序 AppID（`code2session` 用）                                                     |
| `WECHAT_APP_SECRET`     | 空     | 微信小程序 Secret                                                                         |
| `WECHAT_DEV_CODE`       | 空     | 开发期放行前缀：非生产环境下，以它开头的授权码可跳过 `code2session`。**生产环境完全忽略** |
| `WECHAT_API_TIMEOUT_MS` | 3000   | 微信授权接口超时（毫秒）                                                                  |

**生成主密钥**：`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`

**为什么密钥缺失要「启动即失败」**：密钥是解密手机号的唯一凭据，
等到用户登录时才炸，症状是「偶发 500」，排查成本极高。宁可启动时明确报错。

**生产环境必须清掉 `WECHAT_DEV_CODE`**：生产环境虽然会忽略它（代码里判 `NODE_ENV`），
但留着它等于给未来某次误改埋雷。

**存量明文手机号要回填**（`users.phone` 改存密文之后）：

```bash
pnpm db:backfill-phone   # 幂等：已是密文的行会跳过
```

回填脚本要 `PHONE_ENCRYPTION_KEY`；跑之前先备份 `users` 表（`pg_dump -t users`）——
回填之后旧代码（按明文查）就查不到人了。

## 常见问题

**`pnpm install` 报 peer dependency 错误**
仓库的 `.npmrc` 已设 `strict-peer-dependencies=false`。若仍失败，先 `pnpm install --no-frozen-lockfile`。

**Prisma 报 `DATABASE_URL` / `DIRECT_URL` 未定义**
`.env` 在仓库根目录，而命令在 `apps/api` 下执行。根 `.env` 已通过 `envFilePath` 支持；若仍失败，显式 `DATABASE_URL=... DIRECT_URL=... pnpm db:migrate`。

**托管 PG（Neon）连接串怎么填**
`DATABASE_URL` 用**连接池**地址（主机名带 `-pooler`），`DIRECT_URL` 用**直连**地址 —— Prisma 迁移需要直连，因为 DDL 与 advisory lock 不支持走 PgBouncer。密码含 `@` `?` `#` 等特殊字符时必须做 URL 编码，否则表现为「连不上但配置看着没错」。

**AI 服务启动即退出**
检查 `apps/ai-service/.venv` 是否存在：`uv sync --all-extras`。若 `ANTHROPIC_API_KEY` 为空，服务仍能启动，但模型调用会走降级路径。

**端口被占用**
改根 `.env` 里的 `API_PORT` / `ADMIN_PORT`，前端 Vite 代理目标也要同步改（`apps/app/vite.config.ts`）。

⚠️ **AI 微服务的端口是 8765，且不由 `AI_SERVICE_PORT` 决定** —— 真正起作用的是
`AI_SERVICE_URL`（api 连哪个地址读它）。`AI_SERVICE_PORT` **没有任何代码读**，
只当声明用。改端口时两个都要改：`.env` 里的 `AI_SERVICE_URL` 换端口，
`pnpm dev:ai` 脚本里的 `--port` 也换（`package.json`）。
端口写错的后果是**静默降级** —— 连不上 AI 服务时意图走规则版、稠密通道缺席、
理由回退文案，接口照样 200，界面看上去「只是没那么准」。

**改了 `packages/shared` 但前端类型没变**
跑 `pnpm codegen`。前端的 `@citybuddy/shared` 走 workspace 软链，通常无需重新 install；若仍异常，`rm -rf node_modules && pnpm install`。

**改了 `packages/shared` 但 `apps/api` 的 typecheck 没报错（或反之，报一堆 TS2307）**
0009a 起 **api 读的是 shared 的构建产物**（`packages/shared/dist/*.d.ts`），不是源码 ——
所以改了契约要先 `pnpm --filter @citybuddy/shared build`。

这一步现在**已经自动化**：`apps/api` 的 `dev` / `build` / `typecheck` / `test` /
`test:cov` / `test:e2e` / `codegen` 都以 `pnpm run ensure:shared` 开头，产物缺失会自己建出来
（实测：`rm -rf packages/shared/dist` 后直接 `pnpm --filter @citybuddy/api dev`，
能自愈并起服务）。根脚本 `pnpm typecheck` / `pnpm test` 也前置了同一步。

⚠️ **但"改了契约"仍然要手动重建**：`ensure:shared` 只在**脚本启动那一刻**跑一次，
`nest start --watch` 起来之后你再去改 shared，api 的 watch **不会**重新构建 shared ——
症状是「api 侧没报错，用的还是旧类型」，手动跑一次
`pnpm --filter @citybuddy/shared build` 即可。

| 症状                                                 | 原因                                                                              |
| ---------------------------------------------------- | --------------------------------------------------------------------------------- |
| 改了 shared 的类型，api 侧没报错                     | `dist` 还是旧的（watch 不跟着重建），手动 `pnpm --filter @citybuddy/shared build` |
| 39× `TS2307: Cannot find module '@citybuddy/shared'` | 走了**不经 api 自己脚本**的入口（如某个 CI job 直接调 `tsc`），先构建一次 shared  |

⚠️ **`admin` 与 `app` 仍读源码**（admin 走 `transpilePackages`、app 走 vite alias），
只有 api 走产物 —— 这是刻意的（见 `design.md` D4.1），不是漏改。

**`nest build` 退出码 0 但 `dist/` 是空的**
删掉 `apps/api/dist/tsconfig.build.tsbuildinfo` 再构建。根因是增量编译的 buildinfo 说
「已是最新」而产物被 `deleteOutDir` 清掉了 —— 0009a 已把 buildinfo 移进 `dist/` 内，
正常不会再遇到；若你手工删过 `dist` 里的部分文件，仍可能撞上。

## 验证

```bash
pnpm typecheck      # 根脚本会先构建 shared，再 -r 到各包
pnpm lint
pnpm test
pnpm test:hooks     # 三个 guard 钩子自身的测试
node scripts/spec-validate.mjs
pnpm test:e2e       # ⚠️ 跑之前先停掉手工起的实例（8GB 内存，见交接单 §3）
```

⚠️ **判定成败要看命令自己的退出码，不要接管道**：`xxx | tail -40` 的退出码是 `tail` 的。
要留日志就重定向：`xxx > out.log 2>&1; echo "EXIT=$?"`。这条在 `docker build` 上
已经咬过两次（构建失败却显示 `exit code 0`）。
