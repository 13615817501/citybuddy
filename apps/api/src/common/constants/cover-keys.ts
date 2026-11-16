/**
 * 封面图对象 key 的格式约定。
 *
 * **key 由服务端生成，客户端不能自定义** —— 否则就能覆盖别人的对象，
 * 或者写到桶外的路径上去。所以格式是后端的**唯一事实源**：
 * 生成（`buildCoverKey`）与校验（`isCoverKey`）用的是同一个约定。
 *
 * 格式：`activities/{yyyy}/{mm}/{uuid}.{ext}`
 * - 前缀 `activities/` —— 同时是**归属标记**（这一段的 key 都是活动封面图）；
 * - 年月 —— 便于按时间清理与排障；
 * - uuid —— 唯一，避免同名互相覆盖；
 * - 扩展名 —— 由上报的内容类型推出，不取自用户提供的文件名。
 */
export const COVER_KEY_PREFIX = "activities/";

/** uuid v4（小写十六进制 + 连字符）—— 与 Prisma 的 `uuid()` 默认值一致。 */
const UUID_PATTERN =
  "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** 允许的扩展名 —— 与 `COVER_CONTENT_TYPES` 一一对应。 */
export const COVER_KEY_EXTENSIONS = ["jpg", "jpeg", "png", "webp"] as const;

/** 对象 key 的完整格式。 */
export const COVER_KEY_PATTERN = new RegExp(
  `^${COVER_KEY_PREFIX}\\d{4}/\\d{2}/${UUID_PATTERN}\\.(?:${COVER_KEY_EXTENSIONS.join("|")})$`,
);

/** 这个 key 是不是合法的活动封面图对象 key。 */
export function isCoverKey(value: string): boolean {
  return COVER_KEY_PATTERN.test(value);
}

/**
 * 由对象 key 派生公开可访问地址。
 *
 * `publicBaseUrl` 是**含桶名的前缀**（本地是 `http://localhost:9000/citybuddy`）——
 * 公开地址会随部署变化，**对象 key 不会**，所以库里存 key、地址现算。
 */
export function coverUrlOf(publicBaseUrl: string, coverKey: string): string {
  return `${publicBaseUrl.replace(/\/+$/, "")}/${coverKey}`;
}

/** 内容类型 → 文件扩展名。 */
export function extensionOf(contentType: string): string {
  switch (contentType) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    default:
      // 兜底用 jpg —— 上游已经校验过内容类型，这里不该走到
      return "jpg";
  }
}

/** 文件扩展名 → 内容类型（`extensionOf` 的反向映射）。 */
const CONTENT_TYPE_OF_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

/**
 * 由对象 key 推出它**声称**的内容类型。
 *
 * **是「声称」，不是「实际」** —— key 的扩展名是签发时按客户端上报的
 * `contentType` 拼出来的，客户端可以撒谎。
 * 真实类型要靠文件头（magic bytes）判定，见 `moderation.service.ts`。
 */
export function claimedContentTypeOf(coverKey: string): string | null {
  const match = /\.([a-z0-9]+)$/i.exec(coverKey);
  if (!match) return null;
  return CONTENT_TYPE_OF_EXTENSION[match[1].toLowerCase()] ?? null;
}
