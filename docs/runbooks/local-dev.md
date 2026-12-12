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
pnpm --filter @citybuddy/api prisma:seed

# 5. 起服务
pnpm dev          # Node 侧并行
pnpm dev:ai       # Python 侧另开一个终端
```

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

| 变量                             | 默认值 | 作用                                                                     |
| -------------------------------- | ------ | ------------------------------------------------------------------------ |
| `DISCOVERY_COLD_START_THRESHOLD` | 5      | 候选少于这个数时启用「官方活动与高信用分优先」的冷启动排序               |
| `DISCOVERY_RATE_LIMIT_MAX`       | 10     | 单用户在窗口内的匹配请求上限；超限走条件筛选并在响应里标 `degraded=true` |
| `DISCOVERY_RATE_LIMIT_WINDOW_MS` | 60000  | 限流窗口（毫秒），按滑动窗口计数                                         |

**限流在开发环境不生效**（`NODE_ENV !== production` 时豁免），运营号（`operator` / `admin`）也不受限 ——
否则本地演示与 B 端调试台每换一个种子活动就要等窗口滚动。要在本地验证限流行为，
把 `NODE_ENV` 设成 `production` 再打接口。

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

## 验证

```bash
pnpm typecheck
pnpm lint
pnpm test
node scripts/spec-validate.mjs
```
