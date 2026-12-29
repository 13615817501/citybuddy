# seed-assets —— 种子封面资产

演示用的**种子活动封面图**：随代码入库，克隆后一键启动即有，**不需要手工补图**。

## 这里面是什么

| 路径            | 说明                                                |
| --------------- | --------------------------------------------------- |
| `covers/*.png`  | 5 张封面图（1200×630）—— **全部由脚本生成**，见下   |
| `manifest.json` | 资产清单：图片 ↔ 种子活动的对应关系、类目、内容类型 |

## 图片是怎么来的（为什么可以放心入库）

**`scripts/generate-seed-covers.mjs` 生成的** —— 零依赖（只用 `node:zlib` + 手写 PNG 编码）。

- **没有真人照片、没有二维码、没有微信号、没有任何引流内容**
  —— 抽象几何构图，**由构造保证**合规；
- **没有第三方素材** ⇒ 没有版权问题（仓库是 Public 的，第三方授权无法自证）；
- **可复现**：脚本是事实源，图片是产物。要换配色/构图，改脚本重跑即可。

重新生成：

```bash
node scripts/generate-seed-covers.mjs          # 生成
node scripts/generate-seed-covers.mjs --check  # 校验产物是不是最新（不改文件）
```

`scripts/check-seed-assets.mjs`（挂在 `pnpm lint` 上）会机械校验：
清单与文件一一对应、文件是**合法 PNG**（魔数 + IHDR 宽高）、宽高与体积在上限内、
目录里没有未登记的多余文件、**清单里的活动 id 真实存在于 `apps/api/prisma/seed.ts`**。

## ⚠️ 这些图**不经过**封面合规检测

封面图合规检测（`apps/api/src/modules/moderation/moderation.service.ts`）是**发局路径**的事：
用户传图时系统读回对象做规则 + 语义判定。

**种子封面绕过它** —— 这是**刻意的**，理由有两条：

1. 种子数据是**直写库**的（`prisma/seed.ts` 不经过 API），本来就没有「用户在传图」这回事；
2. 合规性由**构造**保证（脚本生成的抽象构图里没有可被判定为违规的内容）。

所以这张图**不能**当成「发局路径的合规判定能被绕过」的证据 —— 那是另一条链路，有自己的测试。

## 对象 key 是怎么定的

对象 key 由后端按确定性规则推导（`apps/api/prisma/seed-cover-plan.ts`）：

```
activities/2026/01/{种子活动 id}.png
```

- 种子活动 id 本身就是 uuid ⇒ 拼出来的 key **仍然满足**既有的封面 key 约定
  （`isCoverKey()`，`apps/api/src/common/constants/cover-keys.ts`）—— 不需要改公共约定；
- **确定性** ⇒ 重跑覆盖同一个对象，不产生孤儿对象、地址不变。

库里只写 `cover_key`；**公开地址是读时现算的**（`coverUrlOf(publicBaseUrl, coverKey)`）⇒
换部署地址 / 上 CDN **不需要重跑 seed**。

## 装配脚本

```bash
pnpm db:seed:covers
```

幂等：建桶 → 上传对象 → `UPDATE activities SET cover_key = … WHERE id = …`。
**只更新，不新建活动、不删库里的行** ⇒ 把某个种子条目从 `seed.ts` 里删掉再重跑，
库里的行仍然在（与「seed 是 upsert」那条既有说明一致）。

三个 `S3_*` 地址的**受众各不相同**，别混：

| 变量                  | 谁用                              | 本地值                                                           |
| --------------------- | --------------------------------- | ---------------------------------------------------------------- |
| `S3_ENDPOINT`         | **服务端**（本脚本连对象存储）    | `http://minio:9000`（容器内）/ `http://localhost:9000`（宿主机） |
| `S3_PRESIGN_ENDPOINT` | 浏览器直传（发局路径）            | `http://localhost:9000`                                          |
| `S3_PUBLIC_BASE_URL`  | **浏览器** GET 封面（拼公开地址） | `http://localhost:9000/citybuddy`                                |

⚠️ **不要改写 URL 里的 host 来绕过签名** —— SigV4 把 `Host` 算进了签名，改了就是 403
（见 `docs/notes/pitfalls.md` 2026-12-13 那条）。

## 前端兜底（为什么「对象不在」也不会裂图）

C 端的封面是**两段式**的：`coverUrl` 为空、或图片加载失败 ⇒ 渲染设计系统内的**渐变占位图**
（`ACTIVITY_COVER_PLACEHOLDER`，`apps/app/src/constants/placeholders.ts`），
**不留白、也不出现破图图标**。

所以：看到**饱和色块** = 真封面；看到**浅紫柔光** = 占位图。两者一眼能分。
