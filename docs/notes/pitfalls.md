# 踩坑记录（pitfalls）

> **用法**：做一条记一条，**当场写**。事后回忆补的会像编的，只有即时的记录才有价值。
>
> **格式**（每条四段）：
>
> ```
> ### <日期> · <一句话标题>
> **现象**：看到了什么
> **原因**：真正的机制是什么
> **如何定位**：靠什么发现的（这一段最值钱 —— 它证明你会排查而不是猜）
> **如何修复**：改了什么，以及有没有更根本的修法
> ```
>
> 这份文件最终会成为 README「这个项目里，我搞错了什么」一节的素材。

---

### 2026-11-06 · 边界守卫把 `.env.example` 当成密钥文件拦下

**现象**：想修改 `.env.example` 里的对象存储配置，PreToolUse 钩子直接阻断，报「禁止写入 .env —— 密钥文件禁止写入」。

**原因**：守卫的正则是 `/(^|[\\/])\.env(\.|$)/`，它匹配的是「`.env` 开头」而不是「文件名恰好是 `.env`」。`.env.example` 因此被误伤。

**如何定位**：钩子把命中路径和原因都打了出来，看到路径是 `.env.example` 而不是 `.env`，立刻意识到是规则过宽而非环境变量真被写入。

**如何修复**：给规则加 `allow` 白名单 —— `/(^|[\\/])\.env.*\.(example|template|sample)$/`。**根本修法**：这类"路径级安全规则"应该区分**精确文件名**与**前缀匹配**，前者用 `===` 判断，后者才用正则。

---

### 2026-11-06 · 守卫解析失败时静默放行（fail-open）

**现象**：用 PowerShell 管道喂 JSON 给守卫脚本，`Write .env` 竟然**没有被拦截**，而同样的 payload 用 bash 喂就会被拦。

**原因**：PowerShell 5.1 把字符串管道给原生命令时的编码处理与 bash 不同，脚本的 `JSON.parse` 抛异常 → 被 `catch` 吞掉 → `process.exit(0)`（放行）。**一个安全守卫在解析失败时选择了放行。**

**如何定位**：同一份 payload 在 bash 下拦截、PowerShell 下不拦截，差异只可能来自输入编码或异常路径；于是去读守卫的 `catch` 分支，确认了 `exit 0`。

**如何修复**：解析失败改为 `exit 2` 并在 stderr 说明原因 —— **安全类守卫必须 fail-closed**（无法判断时宁可拦住）。同时把 `.env` 的 allow 白名单补上，避免"改成 fail-closed 后正常编辑也被拦"。

**教训**：任何"校验/守卫"逻辑的默认分支都要显式决定是 fail-open 还是 fail-closed，并且这个决定要写进注释。

---

### 2026-11-06 · YAML 里行首的 `**` 被当成 alias 语法

**现象**：写 `openspec/config.yaml` 时，OpenSpec CLI 报 `Warning: could not parse config.yaml (Unexpected scalar at node end at line 40, column 24); ignoring it.` —— 配置被**静默忽略**，而文件看起来完全正常。

**原因**：YAML 里 `*` 是 alias（锚点引用）的起始符。规则列表里的 `- **Out of Scope**，明确...` 以 `*` 开头，被解析器当成 alias 节点。

**如何定位**：报错给了行号列号 → 读第 40 行 → 发现该行以 `- **` 开头，而其它能解析的行不以 `*` 开头。

**如何修复**：所有这类字符串用双引号包起来。

**教训**：YAML 的隐式类型（`*` `&` `#` `@` `!` `|` `>`）在"看起来是普通文本"时会静默出错 —— **写配置类文件，含特殊字符的字符串一律显式加引号**。

---

### 2026-11-06 · OpenSpec 的 MODIFIED 必须完整重述原 Requirement

**现象**：为 `enrollment` 写规格增量时，把「报名成功后生成入场暗号」直接改写成「报名成功后展示团长联系方式」，放在 `## MODIFIED Requirements` 下，`openspec validate` 报 `not found`；改成 ADDED 后又报 `omits scenario(s) the current spec still has`。

**原因**：MODIFIED 的语义是**整块替换** —— 标题必须与现有规格逐字一致，且原有场景必须全部保留（否则归档时会丢失内容）。而"暗号 → 联系方式"是**语义替换 + 语义删除**，正确写法是 `REMOVED`（带 Reason 与 Migration）+ `ADDED`（新 Requirement）。

**如何定位**：错误信息里明确列出了"当前规格还有哪些场景没被带上"，反查现有规格即可确认是"整块替换"而非"增量追加"。

**如何修复**：拆成 `## REMOVED Requirements`（保留原文 + **Reason** + **Migration**）+ `## ADDED Requirements`（新条目）。

**教训**：理解 delta 语义的关键 —— **MODIFIED = 整块替换，ADDED = 追加，REMOVED = 带理由删除**。写之前先确认是"改内容"还是"换语义"。

---

### 2026-11-06 · 第三方镜像拉不到时，先分清"网络问题"和"授权问题"

**现象**：`minio/minio:latest` 拉取失败，报 `denied: requested access to the resource is denied / unauthorized: authentication required`。一度以为是本地网络/镜像加速器的问题。

**原因**：报错是**结构化的鉴权拒绝**，不是超时或 EOF —— 说明镜像可达，只是**仓库需要授权**。加速器（daocloud / 1ms.run 等）代理的是同一个上游，因此继承同样的限制。

**如何定位**：用 `docker manifest inspect` 逐个试，并**对比错误类型**：`denied/unauthorized`（权限）vs `EOF/timeout`（网络）。中途还遇到过一次全部候选都报 EOF —— 那次是真网络抖动，重试即可恢复；**如果不做这个区分，很容易把网络抖动误判成"全部不可用"**。

**如何修复**：换用 `pgsty/minio:RELEASE.2026-02-14T12-00-00Z`（官方发行版的镜像代理）。

**教训**：镜像拉取失败要**先分类型**再下结论 —— 权限问题重试无用，网络问题重试有用。两者混为一谈会浪费大量时间。

---

### 2026-11-08 · 两端测试都绿，拼起来却静默失效（契约错配）

**现象**：AI 服务与 API 各自的单测全绿，但 `/discovery` 返回的预算与时段永远是空的，匹配理由也全是空 —— 接口正常返回 200，**没有任何报错**，只是「结果没那么准」。

**原因**：三个独立的形状漂移叠在一起。

1. **字段名**：AI 服务（Python）用 snake_case（`budget_cents`），API 侧按 camelCase 读（`raw.budgetCents`）→ 读到的永远是 `undefined`。
2. **形状**：理由端点返回的是**数组** `[{activity_id, reason}]`，API 侧按 map 读 → `Object.entries(array)` 拿到的是数组下标 `"0"`、`"1"`，**每一条理由都丢失**，而代码不报错。
3. **语义**：时间约束 AI 给绝对时间点（ISO），API 要「一天中的小时」—— 即使字段名对了，语义也错（库里活动都在未来，「今天 18:00 前」会把全部活动过滤掉）。

**如何定位**：不是靠读代码猜的，是**把真实响应打出来**——`curl` AI 服务拿到实测 JSON，与 API 侧的读取代码逐字段对照，三个漂移一眼看全。关键是：**「两边测试都绿」恰恰是最危险的信号**，因为它让人以为契约已经被验证过了。

**如何修复**：

1. **显式契约层**：新建 `apps/api/src/modules/discovery/ai-contract.ts`，AI 服务的响应一律先经它解析再落到 API 内部的 `Intent` 形状；`callAi` 改成返回 `unknown` 而不是泛型 `T`，去掉「类型断言即契约」的错觉。
2. **缺字段就抛错**：解析器逐字段检查，缺一个就抛异常（调用方据此降级到规则版），**绝不当成空值**。camelCase 漂移现在会炸，不会静默丢约束。
3. **时间统一为小时**：AI 服务的 `IntentResult` 改用 `earliest_hour`/`latest_hour`（0–23），规则降级分支同步改；prompt 升到 v2。
4. **顺带对齐了规则语义**（同一个字段的判定标准必须两边一致，否则「评测的数字 ≠ 用户看到的」）：预算只认**硬上限**（「人均一百左右」不再是硬约束）、类别关系补上 `category_mode`（`all`/`any`）、关键词表补齐「运动」「city walk」。

**教训**：

- **契约必须有单点定义源 + 显式解析层**。跨进程 HTTP 不在 `packages/shared` 的管辖范围内，但它同样需要「唯一定义源 + 显式适配」，否则就是下一个静默失效。
- **两端测试都绿 ≠ 契约对上了**。契约的测试必须写在**边界上**：拿一端的真实响应喂另一端的解析器。
- **「静默失效」比「报错」危险得多**。宁可炸掉降级，不要悄悄丢约束。

---

### 2026-11-08 · 同一个字段，两边的判定标准不一样（比字段名错更隐蔽）

**现象**：修完上面的契约错配后，发现就算字段名对上了，同一个 query 在**评测**和**线上**跑出来的结果仍然不一样。

**原因**：两边的**规则**不一样，不只是字段名不一样。

- 预算：AI 服务的解析把「左右/上下」当成预算标记（`人均一百左右` → 硬上限 10000），API 规则版明确把模糊量词排除（软期望，不是排除条件）。
- 类别关系：AI 服务压根没有 `category_mode` 字段，「吃饭**或者**喝咖啡」会被按 AND 处理 → 两类活动都被过滤掉 → 结果为空。
- 关键词表：`intent.py` 的注释写着「刻意与 `retrieval/intent.ts` 逐条对齐」，实际差了「运动」和「city walk」两条。

**如何定位**：对着两个文件逐条比对规则，而不是比对字段名 —— 注释里那句「逐条对齐」反而是误导来源。

**如何修复**：把「对齐」这件事变成**可执行的**——共用同一套标记词与阈值（`EVENING_START_HOUR = 18`、`HARD_CAP_BEFORE/AFTER`、`SOFT_BUDGET_QUANTIFIER`），并用同一批断言同时锁住两端。

**教训**：**字段名对齐只是契约对齐的最低门槛**。跨实现的同一个语义（预算是不是硬上限、类别是 AND 还是 OR）必须共用同一份规则定义，否则「线上」和「评测」测的是两个不同的系统，指标再有说服力也没意义。

---

### 2026-11-09 · 「鉴权守卫 DI bug」的诊断是错的 —— 真因在构建链

**现象**：交接单说所有接口 500，报 `TypeError: Cannot read properties of undefined (reading 'getAllAndOverride')`，判定是 `@nestjs/passport` 的 `AuthGuard()` mixin 工厂不发出 `design:paramtypes`，导致 `Reflector` 没被注入；给了「改成组合式委托」的修法。

**原因**：**那个报错是运行方式造成的，不是守卫本身的问题。** `nest start` 当时是坏的（见下一条），于是用 `tsx` 启动 API —— 而 tsx 底层是 esbuild，**esbuild 不支持 `emitDecoratorMetadata`**。没有装饰器元数据，Nest 就无法解析构造函数参数类型，`Reflector` 根本没被请求过 → `this.reflector` 是 undefined。

**如何定位**：改用 `tsc` 编译产物启动后，`/health` 立刻返回 200（`/health` 也走守卫，守卫第一行就调 `this.reflector.getAllAndOverride`）—— **反射器注入其实是好的**。于是换了个 query 重新试，暴露出真正的第二个错：`Unknown authentication strategy "jwt"`。

**如何修复**：

1. 补 `JwtStrategy`（`PassportStrategy(Strategy)` + `super({jwtFromRequest, secretOrKey})`）并在 `AuthModule` 的 `providers` 里注册 —— **之前根本没注册任何 passport 策略**，所有需要鉴权的接口必然 500。
2. 守卫本身**不用改**：`JwtAuthGuard extends AuthGuard('jwt')` 的 `Reflector` 注入是好的。

**教训**：

- **上一份诊断也是靠「实测」得来的，照样可以是错的。** 正确做法是：先让系统用**标准方式**跑起来，再判断代码有没有问题 —— 否则你可能在给一个「运行方式不对」的现象找代码里的原因。
- **Nest 应用的 DI 依赖 `emitDecoratorMetadata`，所以不能用 esbuild 系的工具跑**（tsx / esbuild / swc 都不行）。Nest 应用只能用 tsc 产物启动。

---

### 2026-11-09 · 构建产物路径错了，`nest start` / `pnpm start` / Dockerfile 全是坏的

**现象**：`nest build` 成功，但产物在 `dist/apps/api/src/main.js` 而不是 `dist/main.js`；`nest start` 报 `Cannot find module '.../dist/main'`；`pnpm start` 同样；Dockerfile 的 `CMD ["node", "apps/api/dist/main.js"]` 指向不存在的文件 —— **镜像根本起不来**。

**原因**：`apps/api/tsconfig.json` 里 `@citybuddy/shared` 用 `paths` 映射到了 **`packages/shared/src`（源码）**。shared 是「只发源码」的 workspace 包（`main: ./src/index.ts`，`build` 只是 `tsc --noEmit`），所以它的 .ts 文件进了 API 的编译程序，TS 取所有输入文件的公共父目录当 rootDir → 变成 monorepo 根 → `outDir` 镜像出 `apps/api/src/...` 这层。

**如何定位**：`find dist -name "main.js"` 看产物到底落在哪；再 `prisma migrate diff` 顺手确认 DB 漂移时发现了另一个问题（见下）。

**如何修复**（当下能跑、代价最小）：

- `tsconfig.json` 显式写 `"rootDir": "../../"`，把镜像路径固定下来；
- 新增 `tsconfig.build.json`（排除 test / scripts / prisma），`nest-cli.json` 指向它；
- `nest-cli.json` 加 `"entryFile": "apps/api/src/main"`（读 `@nestjs/cli` 源码确认过：非 debug 模式下入口是 `join(outDir, entryFile)`）；
- 同步改 `package.json` 的 `start` 与 Dockerfile 的 `CMD`。

**根本修法（留给 0009）**：让 `@citybuddy/shared` 产出 `.d.ts`（`emitDeclarationOnly`）。声明文件不参与 rootDir 推断，产物就会回到 `dist/main.js`。**但这会引入构建顺序依赖**（API 的 typecheck 依赖 shared 先构建），所以没在这次动。

**教训**：**构建产物路径是「接口」，不是细节。** 它同时决定了 dev 命令、`start` 脚本、Docker 镜像、CI 四处。改路径要一次性把这四处都对齐，并且**真跑一次 `nest start` 验证**，不能只看 `nest build` 成功。

---

### 2026-11-09 · Prisma schema 与数据库漂移，`migrate status` 说是「最新」

**现象**：短信登录报 `Null constraint violation on the fields: (openid)`，而 `schema.prisma` 里明明写的是 `openid String?`（可空）。

**原因**：初始迁移 `20261107111029_init` 建的是 `openid VARCHAR(64) NOT NULL`；后来 schema 被改成可空，**但没有生成对应的迁移**。而 `prisma migrate status` 只比对「迁移文件夹 vs 已应用的迁移」，**不比对 schema 与数据库的实际结构** —— 所以它报「Database schema is up to date!」。

**如何定位**：`prisma migrate diff --from-schema-datasource <schema> --to-schema-datamodel <schema> --script` 直接算出差异，输出就一行：`ALTER TABLE "users" ALTER COLUMN "openid" DROP NOT NULL;`

**如何修复**：`prisma migrate dev --name make_user_openid_nullable --create-only` 生成迁移，再 `migrate deploy` 应用。**漂移复查输出「empty migration」才算真修好。**

**教训**：**`migrate status` 说「最新」不等于 schema 与数据库一致。** 判断漂移要用 `migrate diff`。schema 改了就必须补迁移 —— 否则「schema 说的」和「库里真的」是两回事，而 Prisma 不会提醒你。

---

### 2026-11-09 · Nest 全局过滤器的顺序会把 401 变成 500

**现象**：未登录请求 `/discovery` 返回 **500**（`INTERNAL_ERROR`），而不是 401。日志里异常明明是 `UnauthorizedException`（一个 `HttpException`）。

**原因**：注册了两个全局过滤器 —— `HttpExceptionFilter`（`@Catch(HttpException)`，产出契约里的错误体）与 `AllExceptionsFilter`（`@Catch()`，兜底）。Nest 挑过滤器时，**兜底的那个先被选中**，于是所有 `HttpException` 都被降级成了 500。

**如何定位**：冒烟脚本里加了一条「未登录应被拒」的断言，一次就抓到了。日志里异常类型是 `UnauthorizedException`，但响应码是 500 —— 说明**异常对了、映射错了**。

**如何修复**：不依赖 Nest 的挑选顺序，改成**显式委托** —— `AllExceptionsFilter.catch()` 里判断 `exception instanceof HttpException` 就转交给 `HttpExceptionFilter`。这样无论注册顺序如何，401 都是 401。

**教训**：**「兜底过滤器」必须显式让路给专用过滤器**，否则它会把所有错误码都变成 500 —— 而 401 变 500 会让前端把「没登录」误判成「服务器挂了」。**这类问题冒烟脚本一条断言就能抓住**，不要等手工点。

---

### 2026-11-13 · 第三方 SDK 会读进程环境，把我们的配置劫持到别家网关

**现象**：`.env` 里填了 Anthropic 官方格式的 key，调用却 401，报的是
`login fail: Please carry the API secret key in the 'X-Api-Key' field of the request header` ——
**这句话不是 Anthropic 的风格**，是别家网关的文案。

**原因**：Anthropic SDK 会自动读**进程环境变量** `ANTHROPIC_BASE_URL`
（优先级：kwarg > 环境变量 > profile 配置）。而那读的是「谁在跑这个进程的环境」，
不是我们的配置。本机某个 shell 里残留了 `ANTHROPIC_BASE_URL=https://api.minimax.cn/anthropic`，
于是我们的请求全被打到那家网关，用我们的 key 去换人家的 token —— 必然失败。

**如何定位**：读 SDK 源码确认优先级（`anthropic/_client.py` 里 `base_url = os.environ.get("ANTHROPIC_BASE_URL")`），
再打印 `client.base_url` 与环境变量对照 —— 两者不一致就说明被劫持了。
**报错文案的「口音」是很强的线索**：不是我们调的厂商，就说明地址被换过。

**如何修复**：用自己的变量名（`AI_BASE_URL`）+ **显式传进 SDK**（kwarg 优先级最高）。
顺带：SDK 2.x 把 `api_key` 发成 `Authorization: Bearer`，而多数中转认 `x-api-key`，
所以两个头都带。

**教训**：**凡是会自动读环境变量的第三方配置项，都要显式覆盖。**
「我们的配置」和「进程的环境」是两回事 —— 前者在 `.env`，后者取决于谁在跑。
在别人机器上跑不通、自己机器上跑得通，多半就是这类差异。

---

### 2026-11-13 · 异常处理器返回元组，把真正的错误吃掉了

**现象**：AI 服务调上游失败时返回 500，日志里只有
`TypeError: 'tuple' object is not callable`，
**原始错误完全看不到**（上游明明返回了 400 + 一句「单批最多 10 条」）。

**原因**：`@app.exception_handler(AppError)` 里
`return exc.status_code, exc.to_dict()` ——
Starlette 要的是 **Response 对象**；返回元组会被当作响应体去调用，
于是异常处理器自己又抛了一个 TypeError，把原始异常盖掉。

**如何定位**：顺着日志里的 `During handling of the above exception, another exception occurred`
找到「上面那个异常」才是真的 —— 这个措辞是明确的信号：
**后面那个是噪音，前面那个才是现场**。

**如何修复**：返回 `JSONResponse(status_code=..., content=...)`。

**教训**：**异常处理路径本身也要测。**
一个「异常时返回 500」的处理器，如果它自己也坏，
就会把所有根因变成同一个 500 —— 排查成本直接翻倍。
另外：上游的非 2xx 要把**响应体**也记进日志（`response.text[:300]`），
上游的限制（批次大小、字段名）通常就藏在 body 里，只记状态码是查不出来的。

---

### 2026-11-13 · 「我们 API 的上限」不等于「供应商的上限」

**现象**：回填脚本按 20 条一批调向量化，全部失败（上游 400）；
而 `EmbeddingRequest.texts` 的 `max_length=256` 看着完全没问题。

**原因**：`max_length=256` 是**我们这个 API** 的上限，
供应商的上限是另一个数 —— 通义系 `text-embedding-v3` 一次最多 **10 条**。
交接单里那句「`max_length=256`（条数上限），API 侧按 20 条一批调，安全」**是错的**：
它把我们的限制当成了供应商的限制。

**如何定位**：二分法打上游（1/5/10/11/16/19 条）→ 10 行 200、11 行 400。
**批量边界是最容易漏的一类限制** —— 单条能通不代表批量能通。

**如何修复**：服务内部按 `EMBEDDING_BATCH_SIZE`（默认 10）切片，
调用方不必知道每个供应商的上限；换供应商只改这一个变量。

**教训**：**凡是「限制」都要分清是哪一层的限制。**
我们定的（可以直接拒绝）和供应商定的（只能适配）处理方式不一样：
前者用 schema 拒绝，后者用切片适配。
交接单/注释里写「上限是 X」时，要写清**谁的**上限。

---

### 2026-11-13 · 少一个 ORDER BY，把「dense 排序弱」写成了结论

**现象**：评测里 dense 通道 Recall@10 = 0.880 但 MRR 只有 0.247。
按这个数字下了结论：「dense 召回强、排序弱 → dense 只用来扩召回，不用来定头部排序」，
并写进了评测报告与交接单。

**原因**：`denseChannel` 的 SQL 是
`SELECT id, (embedding <=> $vector) AS distance FROM activities WHERE embedding IS NOT NULL LIMIT $topK * 4`
—— **没有 ORDER BY**。Postgres 返回堆顺序，通道把「数据库碰巧给的顺序」当成排名写进 `rank`，
RRF 拿到的稠密名次是**偶然的**。

**如何定位**：补单测「按余弦相似度排序返回命中集合」时失败 ——
mock 返回的行是按距离排好的，通道却原样保留了返回顺序。
**单测断言的是「返回集合与相似度排序」，实现只满足了前半句。**

**如何修复**：SQL 加 `ORDER BY embedding <=> $vector`，应用层再排一次
（n ≤ topK×4，成本可忽略），让「排名按相似度」成为通道**自带的语义保证**，
而不是依赖数据库返回顺序。重跑：MRR 0.247 → **0.731**，NDCG 0.299 → 0.732。

**教训**：**指标异常先怀疑测量链路，再怀疑被测对象。**
案例 1 如果没被发现，后面所有排序优化都会建立在「dense 排序弱」这个假前提上，
而正确做法（拿 RRF 权重去调）恰好是本项目明令禁止的动作 ——
假结论比没结论更贵。

---

### 2026-11-13 · 上游「明确拒绝」的错误绕过了降级路径

**现象**：`uv run pytest` 里 `test_api_key_is_required_when_configured` 失败，
报的是 `anthropic.AuthenticationError` —— 而不是测试期望的 200。
查下来：`ANTHROPIC_API_KEY` 被 Anthropic 直连拒绝（401）。

**原因**：`LLMClient.create_message` 的兜底分支是

```python
except Exception as exc:
    status = getattr(exc, "status_code", None)
    if status is None or status in RETRYABLE_STATUS:
        raise UpstreamError(...) from exc
    raise          # ← 401/403/400 原样抛出
```

而 `IntentService.extract` 只接 `except (UpstreamError, AIUnavailableError, InvalidIntentOutput)` ——
**401 不在里面**，于是它一路穿到端点变成 500。
「AI 不可用 → 降级为规则版」这条产品承诺，恰恰在模型服务出问题时失效了。

**如何定位**：不是从测试名看出来的，是从**异常类型**看出来的 ——
测试失败信息里出现的是 SDK 的原始异常类名，而服务层只认识 `UpstreamError`。
「异常类型不在任何一层的名单里」= 降级路径有洞。

**如何修复**：新增 `UpstreamFatalError(UpstreamError)`（`retryable = False`）：
继承 `UpstreamError` 是为了让现有的 `except UpstreamError` 一并接住（降级路径不用为它多写分支），
`retryable` 标记则让 tenacity 只重试 429/5xx —— 401 重试三次只是浪费三倍时间与 token。
另外补了 `test_llm.py`（错误归一）与一条「上游明确拒绝也降级」的意图测试。

**教训**：**降级路径要覆盖「上游的所有失败方式」，而不只是「超时」和「5xx」。**
「明确拒绝」看起来像是「我的请求有问题」，于是被当成了 bug 而不是降级信号 ——
但从产品视角看，认证失败和超时没有区别：**这一次的 AI 用不了**。

---

### 2026-11-13 · 超时预算摊给每次调用，等于把同一个额度花了三遍

**现象**：归档前的 QA 自测里，打一个「AI 服务永不响应」的桩，
`/discovery` 要 **15.1 秒**才返回（`MatchLog.latencyMs=15069`）——
而规格「AI 响应超时」写的是「系统在 5 秒后返回降级结果」。

**原因**：代码里写的是 `AbortSignal.timeout(5000)`，看着像「5 秒超时」，
但它是**每次 AI 调用**各自的超时。一次匹配要调三次 AI
（意图提取 → 向量化 → 理由生成）→ 3 × 5s = 15s。
**超时的语义被搞错了**：用户感受到的是端到端延迟，不是某一次内部调用的延迟。

**如何定位**：不是看代码看出来的，是**打桩测出来的** ——
起一个永不响应的 HTTP 服务指向它，量端到端耗时。
「规格写了 5 秒，实现里也写着 5 秒」却对不上，正是因为**两者的口径不同**：
一个是请求级预算，一个是调用级超时。

**如何修复**：改成**请求级预算**（`AI_BUDGET_MS`）——
请求开始时算好截止时间戳，三次调用共享；
`callAi` 先看还剩多少，**预算耗尽就直接抛错走降级**，不再发起新调用。
实测：15103ms → **5106ms**。

**教训**：**「超时」是端到端的概念，不是调用的概念。**
写 `timeout(5000)` 之前先问一句：这个 5 秒是「这次调用最多等 5 秒」
还是「这个请求总共只能花 5 秒」？后者才是用户能感知的那个数。
另：**验收场景要用「打桩」测**（让依赖真的挂住），不能只测「依赖返回错误」——
两者走的代码路径不一样（超时 vs 异常），只有前者能暴露预算被摊薄的问题。

---

## 待补充

（以下条目在实现过程中按发生顺序追加）

### 2026-11-14 · 加密后的手机号挂唯一索引，唯一性**静默**失效

**现象**：还没发生（预防性）—— 给 `users.phone` 加了 AES-256-GCM 加密后，
原来那个 `@unique` 就成了一个**沉默的地雷**。

**原因**：AES-GCM 每次加密用的 IV 是随机的 → **同一个手机号两次加密得到两个不同密文**。
把密文挂到唯一索引上，唯一性只在「这行数据写进去的那一瞬间」成立：
同一个手机号第二次登录会**插出第二行**，唯一约束拦不住（因为密文确实不同），
查重也失效（`where: { phone }` 拿明文去查密文列，永远查不到）。
症状不是报错，而是**数据慢慢变脏** —— 到 `0006b` 要用团长手机号时才炸。

**如何定位**：写设计时逐字读了「加密」两个字，立刻问「那唯一键怎么办」——
加密与唯一性这两个需求在**同一列上互斥**，不可能同时满足。

**如何修复**：拆成两列 —— `phone` 存密文（**不唯一**），
`phone_hash` 存 `HMAC-SHA256(key, 手机号)` 的确定性摘要（**唯一索引**）。
查用户一律按 hash 查，解密只在真的要显示时做。
摘要用 HMAC 而不是裸 SHA-256：手机号空间只有约 10¹¹ 种，
裸 SHA-256 可以被彩虹表直接枚举出明文。

**教训**：**「加密」和「唯一」不能放在同一列上。**
凡是要加密的字段又需要查重，唯一性就得由**另一个可确定性计算的派生值**承担。
这条对紧急联系人电话（`0004b`）同样成立。

---

### 2026-11-14 · `prisma.user.upsert({ where: { phone } })` 在 phone 不再唯一后直接编译不过

**现象**：给 `users.phone` 去掉 `@unique` 之后，短信登录的
`upsert({ where: { phone } })` 变成 TS 编译错误：
「不能将类型 `{ phone: string }` 分配给类型 `UserWhereUniqueInput`」。

**原因**：Prisma 的 `where` 在 `upsert` 里要求**唯一字段**。
`phone` 不再唯一 → 它不再是合法的 upsert 键。
这不是「顺手改一下」能过的 —— 短信登录整个查用户逻辑都建立在「按手机号查」上。

**如何定位**：改完 schema 跑 `pnpm typecheck`，错误直接指向那行；
读错误信息里 Prisma 给出的合法键列表（`{ id, openid, phoneHash }`）就知道该怎么办。

**如何修复**：短信登录也改成按摘要查 ——
`where: { phoneHash }`，建号时同时写 `phone`（密文）与 `phoneHash`。
**行为不变**（同一个手机号仍然命中同一个账号），只是查的方式换了。

**教训**：**改数据库的唯一约束会顺着调用链往上炸**——
凡是拿它当 upsert 键的地方都要一起改。这条在设计阶段就该列出来
（design.md 的 D1 里写了「查用户一律按 hash 查」，但没点名短信登录也会受影响）。

---

### 2026-11-14 · codegen 是「假生成器」：跑起来显示成功，产物与契约无关

**现象**：`packages/api-client/codegen.mjs` 跑一遍，输出「已生成」，
但 `packages/api-client/src/generated/types.ts` 里的 `ActivityDto`
字段列表**和 OpenAPI 里有没有 Activity schema 完全无关** ——
哪怕 OpenAPI 里一个 schema 都没有，它照样写出同一份文件。

**原因**：脚本只从 `openapi.json` 取了 **3 个枚举**（category / status / feeMode），
**其余字段列表是硬编码在脚本模板里的字符串**。
openapi.json 里找不到 Activity schema 时，它打一句警告就继续了 ——
**警告不是错误**。于是「生成成功」和「产物正确」被混为一谈。

**如何定位**：`docs/plan/roadmap.md` 的缺口台账第 ⑦ 条写着
「所有 200 响应都是空的 —— 所以 api-client 的 `ActivityDto` 字段列表**只能是写死的模板**」。
顺着这句话去看脚本，发现它确实只在**枚举**上是真的，字段全是假的。

**如何修复**：改成按 `components.schemas` 真生成（遍历 schema → 产出 TS 类型），
并且**遇到不认识的构造直接报错退出** —— 静默跳过等于把契约的不一致藏起来。
顺带加了两条防线：
① 单测断言「DTO 声明的字段集合 == 实际返回对象的字段集合」（防 Swagger 与实现漂移）；
② 根 `codegen` 脚本末尾加 `prettier --write` —— 否则 pre-commit 钩子会把生成物改一遍，
下次再生成就「有漂移」了，重跑无漂移这条验证根本验不出来。

**教训**：**「生成成功」不等于「产物正确」。**
一个工具如果在自己缺输入时还能输出看起来合理的结果，它就在骗人。
生成器遇到不认识的输入应该**大声失败**，而不是降级输出。

---

### 2026-11-14 · 参数校验失败返 400，文档写的是 422

**现象**：`docs/api/README.md` 的错误码表一直写着
「`VALIDATION_ERROR` → 422」，但 Nest 的 `ValidationPipe` 默认抛 **400 / `BAD_REQUEST`** ——
前端按文档写的 `error.code === "VALIDATION_ERROR"` 分支**永远不会命中**。

**原因**：Nest 的默认值（400 / BAD_REQUEST）与项目自己定的错误码表（422 / VALIDATION_ERROR）
对不上，而**没有任何自动检查会发现它** —— 代码能跑、测试能过、CI 全绿。
只有真按文档写前端的人才会踩。

**如何定位**：写新端点的错误响应时，发现 `ValidationPipe` 的默认行为与
`packages/shared` 的 `ErrorResponseSchema` 对不上，顺手查了文档与实现的差异。

**如何修复**：`ValidationPipe` 加 `errorHttpStatusCode: 422` +
`exceptionFactory`（产出 `{ code: "VALIDATION_ERROR", message, details }`）。
**影响所有接口的校验失败状态码** —— 目前没有前端消费方，改动安全；
真要更稳妥，应该在有前端消费方之前改，而不是之后。

**教训**：**错误码表是契约的一部分**，它与实现不一致时，
「契约」是错的那一方。文档不会自己更新 —— 得有人在写代码时顺手对一遍。

---

### 2026-11-15 · service 层抛 `BadRequestException`：同一个错误码，400 与 422 混着来

**现象**：0004a 把框架层的参数校验失败改成了 **422 / `VALIDATION_ERROR`**，
但 `activity.service.ts` 里自己抛的 `BadRequestException` **仍然是 400** ——
同一个 `VALIDATION_ERROR` 码，缺字段时是 422、service 判重时是 400。
前端按 `error.code` 分支没影响，按状态码兜底就会漏。

**原因**：0004a 改的是 `main.ts` 里的**全局 ValidationPipe**（框架层），
而 service 层是**手写抛异常**的 —— 那条路没人统一，文档里的错误码表也就没人对着改。
**改了一半**比不改更危险：契约看起来已经统一了。

**如何定位**：写 0005a 的发局校验时，按错误码表逐条核对实现，
发现 `BadRequestException`（400）与表里的 422 对不上 —— 表是 0004a 之前就写的。

**如何修复**：service 层改成**按错误码表选异常类型**
（`UnprocessableEntityException` 422 / `ConflictException` 409 / `ForbiddenException` 403），
并让单测**断言状态码**而不只是断言异常类型。
**教训**：**统一要统一到底** —— 只改框架层不改业务层，等于给同一个码造出两种状态码。

---

### 2026-11-15 · `cancel(id, reason?)` 的 reason 形参没人传 —— 用户填的取消原因被静默丢弃

**现象**：`CancelActivityDto.reason` 收得到、DB 里也有 `cancel_reason` 列，
但取消成功后**原因永远是 null**。原因是 service 调的是 `this.repository.cancel(id)`，
而 repository 的签名是 `cancel(id, reason?)` —— **`reason` 形参根本没人传**。

**原因**：TypeScript 的**可选参数**让「传不传」在编译期完全合法，
`reason?: string` 既不报错也不提示 —— 「有形参但没人用」这种烂味编译器不管。

**如何定位**：写取消边界用例时顺手看了一眼 repository 的签名，发现 `reason?` 一直没人用。

**如何修复**：service 把 `dto.reason` 传下去，并加单测断言
「取消后 `cancelReason` 等于提交的原因；未填时为 null」。
**教训**：**可选形参是最容易藏 bug 的地方** ——
`grep` 一下「有默认值的形参有没有被传」比读代码快。

---

### 2026-11-15 · Prisma 给有数据的表加必填列：先给默认值、回填、再去掉默认值

**现象**：`activities` 要加一列 NOT NULL 的 `ends_at`，`prisma migrate dev` 直接拒绝：
「Added the required column `ends_at` to the `activities` table without a default value.
There are 19 rows in this table, it is not possible to execute this step.」

**原因**：PostgreSQL 的 `ADD COLUMN ... NOT NULL` 对**已有行**没有默认值就等于把 NULL 写进去 → 直接失败。
Prisma 只认「schema 里有没有默认值」，不会替你写回填。

**如何定位**：错误信息里直接写了行数与原因（`There are 19 rows`）—— 一次就定位到是「存量行」问题。

**如何修复**：三步 —— ① schema 里临时给 `@default(now())`，让 `ADD COLUMN` 能过；
② 在**同一个迁移文件**里追加 `UPDATE ... SET ends_at = scheduled_at + duration_minutes * INTERVAL '1 minute'`；
③ 迁移跑完把默认值去掉（`ALTER COLUMN ... DROP DEFAULT` 在同一条迁移里做）。
**附带一个坑**：`--create-only` 第一次失败时**已经写下了迁移文件**（旧版、没有默认值），
改完文件再跑会撞 checksum —— 需要把 `_prisma_migrations` 里那条 rolled-back 记录删掉再重放。
**教训**：**给有数据的表加必填列，本质是「加可空列 → 回填 → 改必填」三步**，
别指望一条 DDL 解决。

---

### 2026-11-15 · `jest.resetAllMocks()` 会把 `jest.mock` 工厂里的实现一起清掉

**现象**：单测里 `jest.resetAllMocks()` 之后，模块工厂里写的 mock 实现**全部失效**：
`new S3Client()` 返回 undefined、`getSignedUrl` 返回 undefined，
报错却是「Cannot read properties of undefined (reading 'replace')」—— 指向业务代码，看不出是 mock 的问题。

**原因**：`resetAllMocks` 复位**所有** mock 的实现，包括 `jest.mock("...", () => ({ x: jest.fn(...) }))`
工厂里刚创建的那些 —— 工厂只在模块被加载时跑一次，之后工厂里的 `jest.fn` 也被复位了。

**如何定位**：错误信息里的 undefined 来自**配置读取**，顺着往回看发现 `configGet` 返回 undefined ——
而它的实现正是被 reset 掉的。

**如何修复**：`beforeEach` 里 reset 之后**把实现重新装回去**
（`configGet.mockImplementation(...)`、SDK 的 mock 也要重新 `mockImplementation`）。
**教训**：**`resetAllMocks` 与模块工厂是两种生命周期** ——
用了模块工厂就要意识到 reset 之后得自己装回去；否则用 `clearAllMocks`（只清调用记录）。

---

### 2026-11-15 · MinIO 新建的桶默认私有 → 封面图公开地址 403

**现象**：封面图直传全链路（取地址 → 直传 → 发局 → 读回）都通，
只有最后一步「公开地址能取到图」是 **403**。直传本身是 200，说明不是签名问题。

**原因**：MinIO（与 S3 一样）新建的桶**默认私有**，对象没有匿名读权限。
预签名 PUT 能上传，但公开 GET 需要桶策略放开 `GetObject`。

**如何定位**：403 而不是 404（对象确实在），说明是**权限**不是**不存在**；
把 403 的来源缩小到「匿名读被拒」。

**如何修复**：`ensureBucket()` 里在确认桶存在后，
若桶**没有策略**（`GetBucketPolicy` 报 `NoSuchBucketPolicy`）就补一份
「只放开 `s3:GetObject`」的公开读策略；**已有策略一律不碰**
（生产的策略可能是 CDN OAC 或更严的，由代码覆盖它是越权）。
**教训**：**「上传成功」不等于「能访问」** —— 端到端冒烟要一直走到「匿名 GET 拿到内容」才算通。

---

### 2026-11-15 · `z.coerce.boolean()` 把环境变量里的 `"false"` 当成 `true`

**现象**：准备给 `S3_FORCE_PATH_STYLE` 加环境变量校验时差点写成
`z.coerce.boolean().default(true)` —— 那会让 `.env` 里写 `S3_FORCE_PATH_STYLE=false`
**变成 true**（`Boolean("false")` 是 `true`）。

**原因**：`z.coerce.boolean()` 走的是 JS 的 `Boolean()` 转换，
而**字符串 `"false"` 是非空字符串 → truthy**。这是 JS 里的经典坑，
Zod 的 `coerce` 不会替你识别字符串语义。

**如何定位**：写 `enum + transform` 之前先在脑子里跑了一遍
`Boolean("false")` —— 结果是 `true`，于是改掉了写法。

**如何修复**：`z.enum(["true","false"]).default("true").transform((v) => v === "true")`，
并补了一条断言「`S3_FORCE_PATH_STYLE=false` 被解析为 false」。
**教训**：**环境变量没有类型** —— 布尔值要么用 `1/0`、要么显式解析字符串，
别指望 `coerce` 懂你的意思。

---

### 2026-11-16 · 列注释写着「加密存储」，代码写进去的是明文

**现象**：读 `enrollments` 的 schema 时看到
`emergency_contact_phone String @db.VarChar(200)`，注释是「加密存储，不回传明文」，
列宽 200 也和 `users.phone` 装密文时一样 —— 一切迹象都指向「已经加密了」。
翻代码才发现 `enrollment.service.ts` 把 DTO 里的值**原样**交给 repository：
**库里躺的是明文，注释只描述了意图**。
更隐蔽的是紧急联系人**姓名**：`toEnrollment()` 直接回传 `row.emergencyContactName`，
明文出现在报名记录的响应里 —— 今天还没有名单接口，所以**暂时没有出口**，
但接口一旦接上就有了。

**原因**：注释与代码之间没有任何机制绑定。列宽、注释、变量名（`emergencyContactPhone`）
都长得像「已加密」，**读代码的人会相信注释**。
而「谁负责加密」这件事在项目里没有明确答案时，每个调用点都会自己判断 ——
不判断的结果就是「没人加密」。

**如何定位**：不是靠读代码发现的，是靠**对不上**发现的 ——
「紧急联系人加密」是 PRD 的硬约束，而 `0004a` 的设计文档里明确写着
「紧急联系人加密归 `0004b`，本 change 不实现」。规格说要有、代码里没有 ⇒ 必然有个缺口。
顺着规格找到写入路径，一眼就看见明文。

**如何修复**：

- 加密**收敛到一处**（`SecretCryptoService` + `phone-crypto.ts` 的通用内核），
  报名路径在 service 里就加密完，**repository 的参数里只会出现密文**；
- 紧急联系人用**独立的 HKDF 子密钥**（独立 salt + 独立 info），与手机号分开；
- 「谁可见」也收敛到一处：紧急联系人有自己的端点，报名记录**默认不带**姓名
  （安全默认值 —— 名单接口不改代码也拿不到）；
- 加了**直接查库**的冒烟断言：「库里必须是 `v1.` 前缀的密文」。
  **根本修法**：**注释不能作为契约**。要么让类型/签名表达「这里只可能是密文」，
  要么让一条自动化断言（查库看密文）来保证 —— 注释只负责给人看。

**教训**：**「读起来像已经做了」是最危险的状态** —— 它让人跳过检查。
「加密」「掩码」「幂等」这类词出现在注释里时，先去代码里确认一次。

---

### 2026-11-16 · API 进程占着 Prisma 引擎 DLL → `prisma generate` 报 EPERM

**现象**：`prisma migrate dev` 建完表后自动 `generate` 失败：
`EPERM: operation not permitted, rename '...query_engine-windows.dll.node.tmp...'`。
迁移**已经建好并应用了**，只是 Prisma Client 还是旧的（没有新模型）。

**原因**：Windows 上 `node.exe` 加载 DLL 期间会**锁住文件**，
运行中的 API 进程（`node dist/apps/api/src/main.js`）正持有
`query_engine-windows.dll.node`，`generate` 要 rename 覆盖它 ⇒ 被系统拒绝。
Linux 上文件句柄可以随便替换，所以这个坑只在 Windows 上出现。

**如何定位**：错误里那个 `.tmp` 后缀的文件名来自 `.prisma\client\` 目录 ——
是 `generate` 自己要写的临时文件，rename 的目标正是被锁住的引擎 DLL。
再对一下「谁在跑」：端口 3000 上有 API 进程。

**如何修复**：先停掉 API 进程 → `prisma generate` → 再用新代码起 API。
**教训**：改 Prisma schema 的流程里，**「生成 Client」这一步要在「重启 API」之前**，
而且在 Windows 上意味着要先停进程 —— 这件事值得写进交接单的「环境 / 启动坑」，
否则下一个会话会再撞一次。

---

### 2026-11-16 · 加了迁移不等于能上线：新旧代码不能同时读写同一列

**现象**：紧急联系人从明文改成密文，迁移建表 + 放宽列宽都做完了。
但如果**先部署新代码、后跑迁移**，新代码写进去的密文会被旧代码当明文读出来；
**先跑迁移、后部署新代码**时，旧代码还在按明文读这一列 ——
库里此刻既有明文（存量）又有密文（新增），旧代码读新增的那些就是乱码。

**原因**：列的**语义**变了（明文 → 密文），而列的**类型**没变（还是 `String`）。
数据库层面看不出来，只有读代码的人知道「这一列现在是什么」。
回填脚本是**第三个阶段**（存量明文 → 密文），它自己也有顺序要求。

**如何定位**：写回滚策略时想到「回退到旧代码会读到乱码」——
**乱码不会报错**，会一路带到响应里，比报错更难查。

**如何修复**：

- 迁移顺序固定为：**① 迁移（建表 + 改列宽，不动数据）→ ② 回填脚本（幂等）→ ③ 部署新代码**；
- 回填脚本**幂等**（已是 `v1.` 前缀的跳过），连跑两次结果一致；
- 提测前 `pg_dump` 备份 `enrollments` 表；
- 冒烟脚本里加一条「报名后**直接查库**看是不是 `v1.` 前缀」——
  把「语义变了」这件事变成一条可自动核对的断言。
  **教训**：**迁移改的是结构，「语义变更」要单独排期** ——
  凡是「这一列/这个字段的含义变了」的地方，都要有一条查库的断言，
  否则新旧代码并存的那几分钟里，什么都不会报错。

---

### 2026-11-16 · 帮写的降级路径把「失败」写成了「成功」

**现象**：AI 服务不可用时，帮写返回的描述是一句 `"快来一起参加吧！"` ——
用户从没写过的内容，他一点「发布」就发出去了。而规格写的是
「AI 不可用时**保留用户输入**」。

**原因**：降级分支当时写成 `description=req.extra_notes or "快来一起参加吧！"`，
把「兜底文案」当成了「保留输入」。更根本的原因是**请求体里没有 `description` 字段** ——
服务端**无从回显**用户写的描述，于是只能编一句。
**降级路径写得对不对，取决于请求体里有没有那个字段** —— 这是设计问题，不是实现细节。

**如何定位**：对着规格的 Scenario 逐条比对，发现「保留用户输入」这条根本没有对应字段；
再往回看请求模型，发现 `CopywritingRequest` 里压根没有 `description`。

**如何修复**：请求体补 `description`；降级时原样回显 `title` 与 `description`，
`tags` 返回空数组（不猜）；响应加 `engine` 字段区分「模型写的」和「用户自己写的」，
前端据此提示「生成失败」。

**教训**：**降级路径要回答「用户的东西还在不在」**。
「服务挂了还给个能用的东西」听起来是好事，但当那个「东西」是**平台替用户编的内容**时，
它比报错更糟 —— 用户不会去看 `engine` 字段。

---

### 2026-11-16 · 抄上游延迟当超时预算，把正常请求推成了降级

**现象**：冒烟脚本里「AI 帮写返回 2xx」过了，但响应是
`engine=fallback, degraded=true` —— 帮写其实**失败**了，只是失败得「很成功」
（返回 200）。同一段代码在上一轮跑却是 `engine=ai`。

**原因**：帮写的超时当时是 8 秒，而上游一次调用**实测要 6.7 秒** ——
余量只有 1.3 秒。负载一上来就越界，于是走了降级。
**超时的数字是照抄别处的**（找局链路是 5 秒预算 / 单次 5 秒），
而上游延迟随负载变化，**照抄的数字没有跟着上游走**。

**如何定位**：冒烟输出里 `engine=fallback` 摆在眼前，但它长得像成功；
于是去翻 API 日志，看到 `POST /api/v1/activities/copywriting 6787ms` ——
**耗时贴着脸压在超时线上**。

**如何修复**：把发局的合规预算放宽到**请求级 15 秒**（文本判定单次 8 秒、
封面图视觉判定单次 12 秒、帮写 15 秒），两次判定共享同一份请求级预算；
并把「帮写返回 `engine=ai`」写进冒烟断言 —— **光断言 2xx 会让降级蒙混过关**。

**教训**：**降级路径必须有自己的断言**。
「接口返回 200」不等于「功能可用」；返回体里那个标记降级的字段才是判据。
另外，写超时之前先量一量上游的真实延迟，别拿别的链路的数字直接抄。

---

### 2026-11-16 · 扩展名是客户端说的，不能拿它当图片类型

**现象**：冒烟里往封面图直传了一个「内容不是 JPEG、但声明 `image/jpeg`」的文件，
平台照单全收 —— 靠 key 里的扩展名判断类型，等于**没判**。

**原因**：对象 key 的扩展名是签发上传地址时按**客户端上报的 `contentType`** 拼出来的
（`activities/{yyyy}/{mm}/{uuid}.{ext}`），客户端可以撒谎。
类型限制真正落在对象存储那一层的是**签名里的 Content-Type**，
而对象存储**不看文件内容** —— 它只管「你说是 jpg 我就存成 jpg」。

**如何定位**：写冒烟用例时故意传一个非 JPEG 内容，问自己「这一条会被哪一层拦下」，
答案是「没有一层」。

**如何修复**：发局时把图片从对象存储**读回**，用**文件头（magic bytes）**判定真实类型，
并与 key 声称的类型比对；不一致 → 判违规。
「读回」不违反「文件不经后端中转」—— 那条约束说的是**上传**路径。

**教训**：**客户端提供的元数据是「声明」，不是「事实」**。
凡是拿它做安全判断的地方，都要有一条「从事实本身重新核对」的路径。

---

### 2026-11-16 · 「先查后写」占名额是 lost update —— 报名记录两条，人数只加一次

**现象**：报名名额的占用原本是「在事务里读 `enrolledCount` → 写 `enrolledCount + 1`」。
两个并发请求同时进来时，两个事务**读到同一个数**、**写出同一个数** ——
报名记录建了**两条**，报名人数却只加了一次。

**原因**：Postgres 默认的 `READ COMMITTED` 下，事务里 `SELECT` 读到的是**快照**，
不是锁。两个事务都看到 `enrolled_count = 1`，都算出 2。
「在事务里」并不等于「串行」—— 事务保证的是**原子性**（全成或全败），
不是**隔离性**（互不干扰）。

**如何定位**：读代码时看到「读出来 → 加一 → 写回去」这个形状就该警觉；
再想「如果同时来两个会怎样」，答案是「都读到 1，都写 2，人数只加了 1」。
单元测试**证明不了**它 —— 测试里的 `$transaction` 就是 `fn(tx)`，天然串行。

**如何修复**：把「资格判定」与「占名额」合成**同一条带护栏的语句**：

```sql
UPDATE activity SET enrolled_count = enrolled_count + 1
 WHERE id = :id AND status NOT IN ('CANCELLED','OFFLINE')
   AND scheduled_at > :now AND enrolled_count < :capacity
```

`UPDATE` 撞上并发更新的行时，Postgres 会**等对方提交，然后按新版本重新判定 `WHERE`** ——
抢不到的那个更新 0 行。于是「先查后写」变成了 compare-and-swap。
真并发只能在**真 HTTP + 真库**上测（冒烟里造「只剩一个名额」的活动，
同时发两个请求，断言只成功一个且人数没超占）。

**教训**：**「放在一个事务里」不等于「不会互相干扰」**。
读到—改—写 的形状要一律当成竞态来审；
能改成「一条带护栏的语句」就别拆成「读 + 写」。

---

### 2026-11-16 · 事务里 catch 住语句错误后，事务已经是 aborted 的了

**现象**：唯一约束冲突（同一活动 + 同一用户重复报名）需要在服务层映射成
`ENROLLMENT_DUPLICATED` 而不是 500。把 catch 写在 `$transaction` 回调**里面**时，
后续的查询会报一个和真实原因毫无关系的错。

**原因**：Postgres 里事务中**任何一条语句失败**，整个事务就进入
**aborted** 状态 —— 之后的语句全部失败，报
`current transaction is aborted, commands ignored until end of transaction block`。
在事务内 catch 住第一个错误再往下查，拿到的就是这个。

**如何定位**：错误信息里出现 `aborted` / `commands ignored` 就是它；
另一种表现是「catch 里想再查一次，结果抛了个更离谱的错」。

**如何修复**：把错误映射放在 **`$transaction` 调用之外** ——
事务内只管抛，事务外再把哨兵错误翻成 HTTP 异常。

**教训**：**事务的错误边界在事务外面**。
事务内部只做「要么全成、要么全败」的事，**解释错误**是外面的活。

---

### 2026-11-16 · 「默认参数是安全的」不等于「整个对象是安全的」

**现象**：`toEnrollment(row)` 的**默认参数**不传紧急联系人姓名 ——
这是 0004b 留的安全默认值，名单接口照着复用就拿不到明文。
但 `toEnrollment` **同时**会把 `row.secretCode` 原样带出来 ——
而入场暗号是**本人可见**的（`GET /enrollments/{id}/secret-code` 有 403 守卫）。
照着「安全默认值」复用，名单里就会带上每个人的暗号。

**原因**：「某个参数有安全默认值」只覆盖**那一个参数**。
同一个函数里其它字段各有各的可见性规则，
它们不因为「这个函数被安全地复用过」就自动安全。

**如何定位**：复用某个 mapper 前，把它的**每一个出参**都问一遍
「这个字段在当前视角下应该给谁看」。枚举 / 暗号 / 联系方式这类
「本人可见」的字段是重灾区。

**如何修复**：名单用**专用的精简结构**（昵称 / 头像 / 状态 / 时间），
不是 `Enrollment` 数组 —— 联系方式类字段**结构上就装不下**。

**教训**：**安全默认值是逐字段的，不是一整个函数的**。
「复用就安全」是最危险的一种安全感 ——
它让人以为不用再看第二眼。

---

### 2026-11-16 · 本地库是用 `db push` 建的，`migrate dev` 会要求重置库

**现象**：给 `prisma/schema.prisma` 加了三张新表，跑
`prisma migrate dev --name add_review_and_credit`，Prisma 输出一段
「Changed the `users` table / `activities` table / ...」的清单，
然后问 **「We need to reset the "public" schema ... All data will be lost」** ——
它要把整个库删掉重建。库里当时有 14 个用户、39 个活动、14 条报名。

**原因**：**迁移历史表是空的**。`prisma migrate status` 显示
7 个迁移文件「have not yet been applied」—— 但表结构明明都在。
说明这个库当初是 `prisma db push` 建的（直接按 schema 推结构，不写迁移历史），
后来把迁移文件补上了，**却没补上历史**。
于是 `migrate dev` 认为「库里的结构和迁移链对不上」，只能重置。

**如何定位**：`prisma migrate status` 说「都没应用」，但 `information_schema`
里表都在 —— 两者矛盾就是历史缺失。先**确认库里有数据**（别直接 reset），
再决定补救方式。

**如何修复**：**baseline**，不要 reset：

```bash
# 把已有的迁移逐个标成「已应用」（不改库里的结构）
for m in <7 个迁移目录名>; do
  pnpm exec prisma migrate resolve --applied "$m" --schema apps/api/prisma/schema.prisma
done
pnpm exec prisma migrate dev --name <名字> --schema apps/api/prisma/schema.prisma
```

标完之后 `migrate dev` 就能正常对比「迁移链的终点」与「库里的结构」，
**只生成新增那一个迁移**，已有数据一根汗毛不动。

**教训**：**「迁移文件在」不等于「迁移历史在」**。
`db push` 与 `migrate` 是两条路：前者不写历史，后者要历史。
两者混用时，`migrate dev` 的第一个动作可能是**删库**——
所以每次跑 `migrate dev` 之前，先看一眼它是不是在提议 reset。

---

### 2026-11-16 · 「过期即失效」只写在 SQL 的 where 里，单测就测不到它

**现象**：信用分的人工纠偏有过期时间。实现成「查调整记录时用
`where: { expiresAt: { gt: new Date() } }` 过滤」，单测里 mock 掉这层查询后，
**已过期的调整照样生效** —— 测试红了，但生产是对的；或者反过来，
把 mock 写成「永远返回有效记录」，测试绿了，而生产里那条过期记录的处理
一行都没被测到。

**原因**：**规则写在数据访问层的过滤条件里，就等于没写在代码里**。
单测 mock 的是「一次查询」，不是「那条规则」—— 测试保护的是 mock 的行为，
不是生产逻辑的行为。规则散在 SQL 里，单测就只能去模拟 SQL。

**如何定位**：单测里 mock 某个查询、然后断言「过期的东西不生效」却失败时，
先问一句：**这条规则到底在代码里，还是在 mock 里？**

**如何修复**：**规则要在看得见的代码里再判一次** ——
SQL 的 `where` 负责「少取数据」（性能），代码里的判断负责「规则成立」
（正确性）。本次两处都判了：

```ts
if (adjustment.revokedAt) continue; // 撤销
if (adjustment.expiresAt.getTime() <= Date.now()) continue; // 过期
```

顺带一个同源的小坑：撤销标记用**真值判断**（`if (revokedAt)`）而不是
`!== null` —— 后者会把 `undefined` 当成「已撤销」，在 mock 里字段缺省时
就会静默跳过记录。

**教训**：**能被 mock 绕过的规则，就该在代码里再写一遍**。
「查的时候过滤掉」和「拿到之后判断」不是一回事：
前者是性能优化，后者才是规则。

---

### 2026-11-17 · SCSS 注释里嵌套块注释，整个样式表编译失败

**现象**：H5 页面整个白屏，Vite 报 `[plugin:vite:css] [sass] expected selector`，
报错指向 `styles/tokens.scss` 的一行**注释**。

**原因**：我在 `/** ... */` 块注释里写了 `` `/* 24px */` `` 当示例 ——
**内层的 `/*` 把外层注释提前结束**，后面的中文说明被当成 CSS 选择器解析，
Sass 立刻报错。块注释**不能嵌套**。

**如何定位**：报错行号指向的是注释里的一行（而且那行看起来完全无害）→
先把注释整段注释掉验证 → 白屏消失 → 再逐行加回来，定位到那一行里的 `/*`。

**如何修复**：注释里不写 `/*`，改成「xx px」这种纯文本说法；
并把这条写进 token 文件的注释里，防止下一个人再犯。
**根本修法**：注释里的示例代码用行内代码的反引号包住**内容**，
而不是连着分隔符一起写。

---

### 2026-11-17 · 玻璃卡片的 `backdrop-filter` 会把 `position: fixed` 的弹层关在卡片里

**现象**：常住区选择的底部弹层，遮罩只盖住了**卡片那一小块**，
弹层下面的页面没有被压暗 —— 看起来像「遮罩没生效」。

**原因**：`backdrop-filter`（和 `transform` / `filter` 一样）会让元素
**创建一个包含块**，于是它的 `position: fixed` 后代不再是相对视口定位，
而是相对**这个元素**定位。弹层当时是放在玻璃卡片**里面**的，
于是 fixed 的遮罩被关在了卡片内部。
（`scroll-view` 也有类似问题：uni-app H5 的 `scroll-view` 内部容器会裁剪 fixed 子元素。）

**如何定位**：先把 `position: fixed` 改成 `absolute` 试 —— 遮罩位置变了，
说明确实是包含块的问题；再顺着祖先链找「谁创建了包含块」，
一眼看到卡片上的 `backdrop-filter`。

**如何修复**：**弹层挂到页面根级**，卡片里只留触发它的字段；
同时把内容区从 `scroll-view` 改成**页面原生滚动**
（设计稿要的本来就是「固定顶栏 + 内容滚动」，原生滚动正好是这个行为）。
**教训**：毛玻璃不只是好看 —— 它会改变子元素的定位语义，
**玻璃容器里不能放 fixed 弹层**。

---

### 2026-11-17 · Playwright 点不中 uni-app 的 `<button>` —— 拦截它的是父元素

**现象**：端到端用例里 `page.getByText('微信一键授权登录').click()` 一直重试到超时，
日志说「`<uni-button>` intercepts pointer events」。

**原因**：uni-app 把 `<button>` 编译成 `<uni-button>`，里面再套一个 `<text>`；
Playwright 解析出的那个 `<text>` 命中了，但它**不是**接收点击的元素，
真正接收的是父级 `<uni-button>` → Playwright 认为点击被拦截，一直重试。

**如何定位**：日志里那句 "intercepts pointer events" 直接点名了拦截者；
再把定位器换成父元素的 class（`.cta`）就通了。

**如何修复**：点 uni-app 的按钮要**点它自己**（`page.locator('.cta')`），
不要点里面的文字。
**教训**：这是「选择器命中了子节点 ≠ 点得到它」的典型 ——
在组件框架里，文本节点常常不是可点击元素。

---

### 2026-11-17 · 只存**类目**就存不下用户的选择，回显必然摊开

**现象**：用户在偏好页勾了 3 个标签，刷新（或退出再登录）后变成 8 个 ——
界面把「点过 1 个」摊成了「一整类都选中」。

**原因**：契约里的 `preferenceTags` 存的是**类目**（8 个），界面勾的是**细分标签**（13 个），
而**一个类目对应多个细分标签**（`sports` → 羽毛球搭子 / 网球双打 / 夜跑小队 / 极限飞盘）。
类目是**可推导的**，选择本身**不可推导** —— 只存类目，回显就只能「按类目反推」，
于是 1 个变 4 个。
第二个症状（重登后少一个标签）是同一个坑的另一面：那 4 个「非类别」标签
（时间与准则）**不在类目集合里**，只能存本地；而退出登录把草稿清空后，
再次登录时「保存本地选择」的代码拿着**空选择**把本地存储覆盖成了空数组 → 彻底丢。

**如何定位**：写了个复现脚本，**每一步都打印「界面上的选中项」与「服务端账号上的值」** ——
四步一打，两处症状立刻分开了：
「刷新后变多」是回显侧的问题（类目反推），
「重登后变少」是保存侧的问题（空选择覆盖了本地存储）。
⚠️ 只看最终截图是分不出这两个的 —— 一个是**多了**，一个是**少了**。

**如何修复**：**存选择本身**。
① 契约加 `preferenceSubTags`（13 个里的若干个），库里加一列 `preference_sub_tags`；
② 写入时**以细分标签为准，类目由它推导**（不给细分标签的老客户端才用类目，且清空细分标签 ——
两份输入不许各说各话，否则会出现「界面显示勾了『剧本杀』，但画像里没有 boardgame」的静默不一致）；
③ 回显**优先读细分标签**，它为空（老数据）时才按类目兜底。
④ 本地存储整个不需要了 → 第二个症状**由构造消失**。

**教训**：**「可推导的量」和「不可推导的选择」不能只存前者** ——
界面回显要的是后者。
另外：**空选择覆盖非空存储**是通用危险写法（清空草稿 ≠ 保存空草稿），
凡是「保存到本地」的代码都要问一句：此刻我真的知道用户要清空吗？

---

### 2026-11-17 · 同一个字段两份语义，账号上会出现静默不一致

**现象**：接口同时接收「偏好类目」与「偏好细分标签」两个字段时，
担心它们打架，于是两个都存了下来。

**原因**：两份输入各说各话时，账号上会出现「界面显示勾了『剧本杀』，
但画像里没有 boardgame」这种**静默不一致** —— 用户以为选上了，检索却看不见。
而两边不一致时，**没有任何报错**（两个值都合法）。

**如何定位**：这类问题不会自己暴露，要**先把两条路径并排画出来**：
「用户勾了什么 → 存了什么 → 检索读什么 → 理由文案说什么」，逐段对齐。

**如何修复**：**以细分标签为准，类目由它推导**（服务端推导，不是客户端算好传上来）——
只有一个事实源，两份输入不会打架。
顺带把「只提交类目（老客户端）」的路径定死：**清空细分标签**，
否则会出现「类目改了、细分标签还是旧的」→ 界面回显撒谎。

**教训**：**同一件事的两个表示，必须有一个是推导出来的** ——
两个都存，就多了一处会漂移的地方。

---

### 2026-11-17 · 异步回显会**抹掉**用户刚做的选择（竞态）

**现象**：端到端用例偶发失败 ——「改了常住区再保存，区域没变」。
截图显示：偏好「徒步骑行」保住了，但常住区回到了服务端的老值「黄浦」。

**原因**：`refreshProfile()`（拉 `GET /users/me` 回填界面）是**登录后异步**跑的。
用户在它返回之前选好了常住区 → 它一落地就把 `districtCode` 覆盖成服务端的老值
→ 用户的刚做的选择**静默消失**（界面看起来「没点上」）。
偏好那边有 `if (selected.length === 0)` 的防护，常住区那边**漏了** →
两者表现不一致，才让截图一眼看出「一个保住、一个被抹」。

**如何定位**：**失败截图就是最好的证据** —— 同一个页面里，
「用户刚点的偏好」活着、「服务端的老值」也活着，两者的差别正好指向
「谁有防护、谁没有」。
⚠️ 这是**偶发**的（取决于接口返回与用户操作谁先到）——
所以它躲过了好几轮「都绿了」的验证，直到某次改动让时序挪了一点。

**如何修复**：回填前先问一句「**用户是不是已经动过**」：

```ts
if (districtCode.value === null) districtCode.value = me.districtCode;
```

**教训**：**异步回显一律不能覆盖用户的当前输入** ——
「服务端是权威」只在「用户没动过」时成立。
每加一个回填字段，就要问一次「这个字段用户能改吗、能改的话防护加了吗」。

---

### 2026-11-17 · 生成 SVG 时，路径数据外面少了一层 `<path>`

**现象**：图标文件生成了、路径几何也对（`getBBox()` 有正常的宽高），
但页面上**什么都不显示** —— 一片空白。

**原因**：生成器的 `fill(body)` 助手期望的是**完整的元素**
（`<path d="…"/>`），而我传了**裸的路径数据** →
文件里变成了 `<svg> M9 5.5Q…</svg>` —— SVG 里根本没有 path 元素，
浏览器合法地什么都不画（**不报错**）。

**如何定位**：文件内容直接看一眼就发现「`<svg>` 后面怎么是 `M9 5.5`」。
配套的几何检查（`getBBox()` 有值）反而误导了我 ——
**几何对 ≠ 能渲染**，因为少的是「元素」不是「路径」。

**如何修复**：生成器里统一走「body 必须是完整元素」，
路径数据由调用方自己包 `<path>`。
**教训**：拼 SVG/XML 这类**结构化文本**时，
「路径数据对」不等于「文档对」—— 少一层标签不会报错，只会静默空白。
