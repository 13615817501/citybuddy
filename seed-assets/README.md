# seed-assets —— 种子封面资产

演示用的**种子活动封面图**：随代码入库，克隆后一键启动即有，**不需要手工补图**。

## 这里面是什么

| 路径            | 说明                                                      |
| --------------- | --------------------------------------------------------- |
| `covers/*.jpg`  | 5 张封面图（≈1200×630）—— 来自**免费可商用图库**，见下    |
| `manifest.json` | 资产清单：图片 ↔ 种子活动、类目、**来源 / 许可 / 摄影者** |
| `fallback/`     | **离线兜底**（脚本生成的抽象几何封面）—— 不入库，见下     |

## 图片是怎么来的（来源与许可）

| 槽位          | 图片                     | 来源                                                                                                  | 摄影者                |
| ------------- | ------------------------ | ----------------------------------------------------------------------------------------------------- | --------------------- |
| 官方 / 羽毛球 | `official-badminton.jpg` | [Pexels 8496267](https://www.pexels.com/photo/shuttlecock-on-badminton-racket-8496267/)               | Amit Rai              |
| 美食 / 咖啡   | `food-coffee.jpg`        | [Pexels 6166751](https://www.pexels.com/photo/6166751/)                                               | Olha Ruskykh          |
| 户外 / 徒步   | `outdoor-hiking.jpg`     | [Pexels 37428810](https://www.pexels.com/photo/sunlit-pathway-lined-with-trees-and-flowers-37428810/) | Anderson Wei          |
| 文化 / 看展   | `culture-gallery.jpg`    | [Pexels 19460384](https://www.pexels.com/photo/paintings-hanging-in-a-corner-19460384/)               | 未确认（见 manifest） |
| 桌游          | `boardgame.jpg`          | [Pexels 2323562](https://www.pexels.com/photo/brown-wooden-chess-piece-set-2323562/)                  | Simon Arroyave        |

- **许可**：全部是 **Pexels License** —— 免费用于商业与个人用途、**不要求署名**
  （但我们仍然在 manifest 里记了出处，方便核查与替换）。
- **这些是「类目示意图」，不是真实活动照片** —— manifest 每条都带
  `note: 演示用类目示意图，非真实活动照片`。
- **选图的三条硬规矩**：① 不出现**可识别人脸**；② 不出现**品牌 logo / 二维码 / 引流文字**；
  ③ 不出现**海报式文字**。
  ⚠️ 例外说明：`official-badminton.jpg`（球拍与羽毛球）上**有厂牌印刷**
  —— 这是**明确选定的**那张（Owner 指定），其余四张均无品牌印刷与人脸。
- **为什么不用设计稿里的图**：`docs/design/screens/**/*.html` 里的图片**全部**指向
  Google Stitch 的临时资源（`lh3.googleusercontent.com/aida-public/…`），
  **许可不明、且是临时地址** ⇒ 不能入库（见 `docs/notes/pitfalls.md` 2026-12-29 那条）。

## 怎么换一张图

1. 从 **Pexels / Unsplash / Pixabay** 挑一张（免费可商用、无人脸 / 无 logo / 无二维码）；
2. 裁成 **≈1200×630**（宽高比 1.8–2.0）并压到 **≤300 KB**；
   Pexels CDN 直接给裁好的版本：
   `https://images.pexels.com/photos/<id>/pexels-photo-<id>.jpeg?auto=compress&cs=tinysrgb&fit=crop&w=1200&h=630`
3. 放进 `covers/`，**并在 `manifest.json` 里登记**（`file` / `activityId` / `category` /
   `contentType` / `sourceUrl` / `license` / `photographer` / `note`）；
4. `node scripts/check-seed-assets.mjs`（挂在 `pnpm lint` 上）过一遍；
5. `pnpm db:seed:covers` 重新装配（**幂等**：同一个对象 key 被覆盖，不会产生孤儿对象）。

守卫会机械校验：清单与文件一一对应、**真图片文件头**（JPEG/PNG/WEBP）、
尺寸在 1200×630 附近、**单张 ≤300 KB / 合计 ≤1.5 MB**、内容类型与扩展名一致、
**每条都有来源 / 许可 / 摄影者 / 说明**、**活动 id 与标题真实存在于 `apps/api/prisma/seed.ts`**、
目录里**没有未登记的多余文件**。

## 离线兜底（`fallback/`，不入库）

`scripts/generate-seed-covers.mjs` 是一个**零依赖**的封面生成器（只用 `node:zlib` +
手写 PNG 编码），产出**抽象几何构图**（类目色 + 母题 + 纹理 + 底部压暗）。
它**不再是默认来源**，只在「拿不到图库素材 / 想离线复现」时用：

```bash
node scripts/generate-seed-covers.mjs   # 产物写到 seed-assets/fallback/
```

产物目录 `seed-assets/fallback/` **已 gitignore**（可随时重建），
守卫会顺带校验它与脚本产物逐字节一致。

## ⚠️ 这些图**不经过**封面合规检测

封面图合规检测（`apps/api/src/modules/moderation/moderation.service.ts`）是**发局路径**的事：
用户传图时系统读回对象做规则 + 语义判定。

**种子封面绕过它** —— 这是**刻意的**，理由有两条：

1. 种子数据是**直写库**的（`prisma/seed.ts` 不经过 API），本来就没有「用户在传图」这回事；
2. 合规性由**选图时的硬规矩**保证（无人脸 / 无 logo / 无二维码 / 无引流文字）。

所以这张图**不能**当成「发局路径的合规判定能被绕过」的证据 —— 那是另一条链路，有自己的测试。

## 对象 key 是怎么定的

对象 key 由后端按确定性规则推导（`apps/api/prisma/seed-cover-plan.ts`）：

```
activities/2026/01/{种子活动 id}.{扩展名}
```

- 种子活动 id 本身就是 uuid ⇒ 拼出来的 key **仍然满足**既有的封面 key 约定
  （`isCoverKey()`，`apps/api/src/common/constants/cover-keys.ts`）—— 不需要改公共约定；
- **确定性** ⇒ 重跑覆盖同一个对象，不产生孤儿对象、地址不变。

库里只写 `cover_key`；**公开地址是读时现算的**（`coverUrlOf(publicBaseUrl, coverKey)`）⇒
换部署地址 / 上 CDN **不需要重跑 seed**。

## 装配脚本

```bash
pnpm db:seed:covers      # 装配（幂等）
pnpm db:verify:covers    # 校验：库里有 cover_key，且公开地址能取回图片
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

所以：**照片** = 真封面；**浅紫柔光** = 占位图。两者一眼能分。
