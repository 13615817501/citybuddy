# 0003-retrieval-pipeline 收尾交接（2026-11-12）

**状态**：分支 `feat/0003-retrieval-pipeline`，7 commit，工作区 干净，未推送。
**下一步第一件事**：建行政区划字典（`packages/shared`）—— 0005a / 0006a / 0008b 都依赖它。
**验证**：`smoke` 九项全绿；typecheck / lint / API 75 tests / AI 39 tests / openspec 7 项全绿。

## 1. 执行顺序

1. 3'.1–3'.5 行政区划编码化（字典 → 迁移+种子回填 → 结构过滤 city 必选 → 契约加 code 字段）→ `pnpm --filter @citybuddy/api test`
2. 冒烟脚本补「区域过滤没丢」断言 → `pnpm --filter @citybuddy/api smoke`
3. 4.6 冷启动阈值可配 + 6.4 限流（**带白名单**：运营号与开发环境不受限）→ `pnpm --filter @citybuddy/api test`
4. 8.2 codegen → `pnpm codegen`
5. 归档 → `openspec validate --all && /opsx:archive 0003-retrieval-pipeline`

## 2. 6 条别改回去（踩过的 / 预防性的，标清）

1. **别按上一份交接单的诊断去改 `JwtAuthGuard`**（踩过）：那份说 mixin 工厂不发 `design:paramtypes`，实测证伪 —— `Reflector` 注入是好的，真因是构建产物路径错导致用 tsx 跑（esbuild 不支持 `emitDecoratorMetadata`），外加 passport 没注册 jwt 策略。守卫动了没坏的代码，真坑却还在。
2. **别把契约层的「缺字段抛错」改成「当空值」**（踩过 —— 原来的 `as T` 断言 + 可选链读字段就是「当空值」）：两端形状漂移的症状是**静默失效** —— 预算被丢、理由全空，接口照样 200。抛错才会降级到规则版并留日志。
3. **别把结构通道重新塞进 RRF 打分，也别改成 rank-then-filter**（踩过 —— 重构前就是那样）：filter-then-rank + 结构通道不参与打分 + 兜底层这套，是 Recall 0.840→0.888、无解误召回 43/3→0/3 的原因；改回去等于把误召回放回去。
4. **别往评测集硬塞「流汗」「出片」这类词**（未踩，但易踩）：那会让规则版拿分，评测集就此失去区分能力 —— 规则版拿了分，就证明不了 LLM 版更强。
5. **别为对齐 4 周去砍功能**（未踩，但易踩）：4 周是第一个可演示里程碑，不是完成线；总量 32.8 人日做不完是正常的，砍功能会让简历上的「全能力」变残缺。
6. **别用 tsx / esbuild 跑 Nest 应用**（踩过）：DI 依赖 `emitDecoratorMetadata`，esbuild 不支持，报出来的错（`Reflector` is undefined）却像守卫的锅。

## 3. 易错点

- 「临港」不是 GB/T 2260 行政区（浦东新片区是功能区），编码化时归 `310115` → 详见 `design.md` D6
- `apps/app` 不能依赖 `@citybuddy/shared`（uni-app 打包 workspace 包有坑），字典只能在 API 侧映射 → 详见 `design.md` D6
- AI 服务侧不要动（区域识别靠中文名子串匹配，换成编码就匹配不上）→ 详见 `design.md` D6
- 冒烟脚本要补一条「区域过滤没丢」断言 → 详见 `tasks.md` 3'.2

## 4. 环境 / 启动坑（只留会阻塞的）

- Docker Desktop 没起 → 数据库连不上（P1001）：先起 Docker Desktop，再 `docker compose up -d` → 详见 `docs/notes/pitfalls.md`
- AI 服务端口是 **8765**（8000 被 Chroma 占）→ 启动 API 时带 `AI_SERVICE_URL=http://localhost:8765`
- 详细见 `docs/notes/pitfalls.md`（顶部有「已推翻」标记，先读再排查）

## 5. 外部依赖（缺了会阻塞演示）

- `ANTHROPIC_API_KEY`：意图提取与理由生成现在全走规则降级（`degraded=true`），评测跑的是规则版 —— 优先
- `EMBEDDING_API_KEY`：dense 通道为空（Recall@10 = 0.120），向量检索这一块答不了 —— 优先
- `.env`：`AI_SERVICE_URL` → `http://localhost:8765`（现在仍是 8000）

## 6. 参考索引（不重抄，只指路）

- 方案与取舍：`design.md` D1（召回架构）、D4（幻觉防护两道闸）、D6（编码化 + 为什么本期不做精确距离）
- 规格增量：`specs/activity-discovery/spec.md`（MODIFIED×3 + ADDED×1，含 P1 精确距离升级路径）
- 坑与误诊：`docs/notes/pitfalls.md`（含「已推翻」标记）
- 任务清单：`tasks.md` 3'.1–3'.7、4.6、6.4、8.2
- 路线图三层与 12/01 口径：`docs/plan/roadmap.md`
