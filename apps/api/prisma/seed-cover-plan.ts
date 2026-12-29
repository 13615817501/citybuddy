import { isCoverKey } from "../src/common/constants/cover-keys";

/**
 * 种子封面装配的**纯逻辑**部分（不碰数据库、不碰对象存储）。
 *
 * ⚠️ **为什么单独一个文件**：装配脚本（`seed-cover-assets.ts`）要做
 * 「建桶 → 上传 → 写库」这些**有副作用**的事，而其中
 * 「对象 key 怎么推」「清单怎么解析」「哪条要跳过」是**纯函数** ——
 * 纯函数才能单测（`apps/api/test/seed-cover-assets.spec.ts`）。
 *
 * 套路与既有的 `seed-anchor.ts` 一致（种子时间锚点也是纯函数 + 单测）。
 */

/** 清单里的一条资产。 */
export interface SeedCoverAsset {
  /** 相对 `seed-assets/` 的路径（如 `covers/official-badminton.png`） */
  file: string;
  /** 目标种子活动 id */
  activityId: string;
  /** 目标种子活动标题（只用于日志与人工排查） */
  title: string;
  /** 活动类目（只用于日志与人工排查） */
  category: string;
  /** 内容类型（如 `image/png`） */
  contentType: string;
}

/** 清单文件。 */
export interface SeedCoverManifest {
  version: number;
  note?: string;
  assets: SeedCoverAsset[];
}

/**
 * 种子封面对象 key 的前缀。
 *
 * ⚠️ **为什么固定在 `2026/01`**：key 里的年月是给人看的（便于按时间清理），
 * 而种子资产是**固定的一批** ⇒ 固定一个前缀比跟着运行日期漂移更好排查。
 *
 * ⚠️ **为什么沿用 `activities/` 前缀**：那是既有封面 key 约定的一部分
 * （`cover-keys.ts` 的 `COVER_KEY_PREFIX`）——
 * 种子封面与用户上传的封面**在同一个命名空间里**，不另造一套。
 */
export const SEED_COVER_KEY_PREFIX = "activities/2026/01/";

/**
 * 由活动 id 推导**确定性的**对象 key。
 *
 * ⚠️ **为什么不用随机 uuid**（发局路径的做法）：随机 uuid 意味着
 * 每跑一次就生成**新对象** ⇒ 旧对象变孤儿、桶里越堆越多、
 * 封面地址每次都不一样（「重跑结果一致」这条要求直接不成立）。
 *
 * ⚠️ **种子活动 id 本身就是 uuid 形态** ⇒ 拼出来的 key
 * **仍然满足 `isCoverKey()`** —— 不需要改既有的 key 约定。
 */
export function coverKeyFor(activityId: string, extension: string): string {
  const key = `${SEED_COVER_KEY_PREFIX}${activityId}.${extension}`;
  if (!isCoverKey(key)) {
    // 拼错格式（比如活动 id 不是 uuid）要**当场抛**，而不是写进去一个读侧认不出的 key
    throw new Error(`种子封面对象 key 不符合既有约定：${key}`);
  }
  return key;
}

/** 内容类型 → 文件扩展名。 */
export function extensionOfContentType(contentType: string): string {
  switch (contentType) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    default:
      throw new Error(`种子封面只支持 jpg / png / webp，收到：${contentType}`);
  }
}

/** 解析并校验清单。 */
export function parseManifest(raw: string): SeedCoverManifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(
      `seed-assets/manifest.json 不是合法 JSON：${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  const manifest = parsed as Partial<SeedCoverManifest>;
  if (
    !manifest ||
    !Array.isArray(manifest.assets) ||
    manifest.assets.length === 0
  ) {
    throw new Error("seed-assets/manifest.json 里没有 assets");
  }
  for (const asset of manifest.assets) {
    if (!asset.file || !asset.activityId || !asset.contentType) {
      throw new Error(
        `seed-assets/manifest.json 里有条目缺字段：${JSON.stringify(asset)}`,
      );
    }
    // 扩展名与内容类型必须一致 —— 不一致时上传出去的对象类型是错的
    const expected = extensionOfContentType(asset.contentType);
    if (!asset.file.toLowerCase().endsWith(`.${expected}`)) {
      throw new Error(
        `清单条目 ${asset.file} 的 contentType（${asset.contentType}）与扩展名不一致`,
      );
    }
  }
  return manifest as SeedCoverManifest;
}

/** 一条待装配的封面。 */
export interface CoverAssignment {
  activityId: string;
  title: string;
  category: string;
  /** 对象存储里的对象 key */
  coverKey: string;
  /** 相对 `seed-assets/` 的图片路径 */
  file: string;
  contentType: string;
}

/** 装配计划的结果。 */
export interface CoverPlan {
  /** 要装配的封面 */
  assignments: CoverAssignment[];
  /** 跳过的条目（目标活动在库里不存在） */
  skipped: { activityId: string; title: string; reason: string }[];
}

/**
 * 生成装配计划。
 *
 * ⚠️ **目标活动不存在 ⇒ 跳过，不新建活动**：
 * 种子清单只处理 `seed.ts` 里列出的那几条；库里多出来的行（种子条目被删过）
 * **不该被这个脚本凭空造回来**，更不该被删掉。
 */
export function planCoverAssignments(
  assets: SeedCoverAsset[],
  existingActivityIds: ReadonlySet<string>,
): CoverPlan {
  const assignments: CoverAssignment[] = [];
  const skipped: CoverPlan["skipped"] = [];

  for (const asset of assets) {
    if (!existingActivityIds.has(asset.activityId)) {
      skipped.push({
        activityId: asset.activityId,
        title: asset.title,
        reason: "库里没有这条活动（种子条目可能已被移除）—— 跳过，不新建",
      });
      continue;
    }
    assignments.push({
      activityId: asset.activityId,
      title: asset.title,
      category: asset.category,
      coverKey: coverKeyFor(
        asset.activityId,
        extensionOfContentType(asset.contentType),
      ),
      file: asset.file,
      contentType: asset.contentType,
    });
  }

  return { assignments, skipped };
}
