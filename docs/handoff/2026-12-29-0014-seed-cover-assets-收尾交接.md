# 0014-seed-cover-assets 收尾交接（2026-12-29）

**状态**：✅ **已实现、已自测、已归档**（`openspec/changes/archive/2026-12-29-0014-seed-cover-assets/`；
新增一条 Requirement「种子数据带可复现的封面资产」并入 `delivery-infrastructure`，
**主 specs 仍 15 份**、`openspec validate --all --strict` **15/15**、**在飞 change 0**）；
**PR #33 已开、CI 全绿**（8 个 job，e2e **114 passed**），**未合并**（等 Owner 拍板）。
**下一步第一件事**：**0014 合并进 main 之后**，开 **0021（已发布活动补传 / 更换封面）** 的
`/opsx:propose`（**只写 proposal，不写业务代码**）。

## 1. 执行顺序

1. **资产**：5 张封面图来自 **Pexels 免费可商用图库**（`seed-assets/covers/*.jpg`）→
   `manifest.json`（逐条记来源 / 许可 / 摄影者）+ `README.md`（选图规矩与换图流程）；
   `scripts/generate-seed-covers.mjs` 保留为**离线兜底**（产物写 `seed-assets/fallback/`，不入库）
2. **守卫**：`scripts/check-seed-assets.mjs`（挂进 `pnpm lint`）
3. **后端**：`apps/api/src/modules/storage/bucket.ts`（抽出建桶 + 公开读策略）
   → `apps/api/prisma/seed-cover-plan.ts`（纯逻辑）→ `apps/api/prisma/seed-cover-assets.ts`（装配）
   → `apps/api/prisma/verify-seed-covers.ts`（校验）
4. **接入点**：根 `db:seed:covers` / `db:verify:covers`、`apps/api/Dockerfile` 的
   `COPY seed-assets`、`docker-compose.yml` 的 `db-init`、`ci.yml` 的 `e2e` job
5. **前端**：`apps/app/test/cover-placeholder.spec.ts`（**业务代码零改动**）
6. **测试**：api `seed-cover-assets.spec.ts`（14 例）、app `cover-placeholder.spec.ts`（6 例）、
   e2e `c16-seed-cover.spec.ts`
7. **文档**：README / 作品集 / local-dev runbook / infra-docker / roadmap / pitfalls（三条新坑）

## 2. 6 条别改回去

1. **封面是「免费可商用图库素材」，来源必须逐条可核查** —— `seed-assets/` 里的 5 张 JPG
   来自 **Pexels**（Pexels License：可商用、不要求署名），manifest 里逐条记了
   `sourceUrl` / `license` / `photographer` / `note`（
   「演示用类目示意图，非真实活动照片」），守卫强制这些字段存在。
   ⚠️ **选图三条硬规矩**：无人脸、无品牌 logo / 二维码 / 引流文字、无海报文字；
   ⚠️ **设计稿里的图一张都不能用**（全是 Stitch 临时资源，许可不明）。
   ⚠️ 例外：`official-badminton.jpg`（Owner 指定的球拍图）上**有厂牌印刷** —— 是**明确选定**的那张。
2. **对象 key 必须确定性** —— `activities/2026/01/{种子活动 id}.{扩展名}`（现在是 `.jpg`）
   （活动 id 本身就是 uuid ⇒ **仍然满足 `isCoverKey()`**，不改公共 key 约定）。
   ⚠️ **别改成随机 uuid**（发局路径的做法）：那样每跑一次就生成**新对象** ⇒
   旧对象变孤儿、封面地址每次都变 ⇒ 「重跑结果一致」这条要求直接不成立。
3. **装配只更新、不新建、不删行** —— 只 `UPDATE activities SET cover_key = … WHERE id = …`；
   目标活动不存在 ⇒ **跳过并告警**（不凭空造活动）。删掉 `seed.ts` 里的条目再重跑，
   **库里的行仍然在**（沿用「seed 是 upsert」那条既有约定）。
4. **装配是「非致命」的一步** —— 对象存储不可用 ⇒ **告警 + 非零退出**，但**不挡整套启动**；
   页面上的封面落到设计系统内的**渐变占位图**。
   ⚠️ **别改成硬失败**：封面是**演示素材**，不是功能依赖 ——
   让对象存储抖一下把整套系统拖下水是拿可用性换好看。但**不许静默**（CI 机械断言兜住）。
5. **建桶逻辑只有一份** —— `apps/api/src/modules/storage/bucket.ts` 的
   `ensureBucketWithPublicRead()` 被 `StorageService`（发局直传）与装配脚本**共用**。
   ⚠️ **别在脚本里抄一份** ⇒ 改策略只改了一处、另一个环境炸。
   （顺带解释了「为什么全新环境里没人发局时桶根本不存在」：桶是**懒创建**的。）
6. **库里只写 `cover_key`，不写 `cover_url`** —— 公开地址是**读时现算**的
   （`coverUrlOf(publicBaseUrl, coverKey)`）⇒ 换域名 / 上 CDN **不用重跑 seed**。
   ⚠️ **别改写 URL 里的 host 来"绕过"签名**：SigV4 把 host 算进签名，改了就是 403。

## 3. 易错点

- **三个 `S3_*` 的受众各不相同**：`S3_ENDPOINT`（服务端）/ `S3_PRESIGN_ENDPOINT`（浏览器直传）
  / `S3_PUBLIC_BASE_URL`（浏览器 GET）。**不许合并、不许改 host**。
- **MinIO 镜像里没有 curl / wget / mc**（只有 bash + coreutils）
  ⇒ 健康检查只能靠 bash 的 `/dev/tcp`；且 compose 会插值 `$var`
  ⇒ **`$line` 必须写成 `$$line`**（写成 `$line` 会被替换成空串 ⇒ 恒失败）。
- **GitHub Actions 的 `services:` 没法传启动命令** —— 而 `pgsty/minio` 的默认 CMD 是
  `minio`（**不带 `server /data`**）⇒ 容器起来就打帮助然后退出。
  ⇒ CI 里改成**显式 `docker run`**（命令自己写全）。
- **S3 SDK 把连接失败包成 `AggregateError`，`message` 是空的** ——
  直接打印 `error.message` 会得到「`seed-cover 失败：`」这种看不出根因的日志，
  而且**重试判定也跟着失效**。⇒ 先拆 `error.errors[]` 再拼 `name + message`。
- **H5 是 hash 路由** —— e2e 里的详情页 URL 必须是 `/#/pages/activity-detail/index?id=…`
  （少了 `#/` 落到 SPA 兜底路由，测的根本不是详情页）。
- **`apps/api/tsconfig.json` 只 include `src` / `test` / `prisma`** ——
  放在 `apps/api/scripts/` 下的 `.ts` **不参与 typecheck** ⇒ 工具脚本放 `prisma/`。

## 4. 环境 / 启动坑

- `docker compose --profile full up db-init` 就能验整条装配链
  （**MinIO healthy → migrate → seed → 装配 → 退出码 0**），不必起整套 8 个容器。
- 本地日常开发（`pnpm dev`）要自己跑一次 `pnpm db:seed:covers`（`db-init` 只在容器路径里跑）。
- **本地库里可能还留着「临时补图」时代的封面**（`activities/2026/12/<随机 uuid>.png`）——
  那是 0009b 时期手工补的，**不会被这次装配清掉**（装配只写清单里那 5 条）。
  想要干净状态就 `docker compose down -v` 重来。
- jest 并行跑会 OOM：`NODE_OPTIONS="--max-old-space-size=4096" npx jest --maxWorkers=2`。

## 5. 外部依赖

- **无新增依赖**（PNG 编码、守卫、校验脚本全部零依赖）；
  前端组件测试走 **SSR 渲染**（`vue/server-renderer`，vue 自带）⇒ **不需要 jsdom**。
- `apps/ai-service` 不受影响。

## 6. 参考索引

- 方案与取舍：`openspec/changes/archive/2026-12-29-0014-seed-cover-assets/design.md`
  （D1 资产来源 / D2 目录与清单 / D3 确定性 key / D4 建桶复用 / D5 写库语义 /
  D6 降级姿态 / D7 三个 S3 地址 / D8 三个接入点 / D9 机械验证 / D10 备选方案与否决理由）
- 坑：`docs/notes/pitfalls.md` 2026-12-29 三条（MinIO 镜像无 curl / AggregateError 空消息 /
  「清单 + 文件」必须机械校验）
- 资产说明：`seed-assets/README.md`
- 运行手册：`docs/runbooks/local-dev.md`「种子封面资产（0014）」一节
- 对外契约：**无变更**（`coverKey` / `coverUrl` 早已存在，`pnpm codegen` 零漂移）
