/**
 * 把本地图片**直传**到对象存储（不经业务后端）。
 *
 * ⚠️ **为什么直传**：封面图的文件流**不经过后端** ——
 * 后端只签一个有时效的预签名 PUT 地址，客户端把文件 PUT 上去，
 * 再把对象 key 回传给发局接口。文件流量不占后端带宽。
 *
 * ⚠️ **跨端的两处差异**（H5 与微信小程序必须跑同一套代码）：
 *   ① 读文件 → H5 用 `fetch(blobUrl).arrayBuffer()`；
 *      小程序用 `uni.getFileSystemManager().readFile()`（不传 encoding → ArrayBuffer）。
 *   ② 发文件 → 两端都用 `uni.request` 的 **PUT** + ArrayBuffer
 *      （`uni.uploadFile` 只能 POST，与预签名 PUT 的签名对不上）。
 */

/** 允许的封面图类型 —— 与后端 `COVER_CONTENT_TYPES` 一致。 */
export const ALLOWED_COVER_TYPES = ["image/jpeg", "image/png", "image/webp"];

/** 体积上限（字节）—— 与后端 `COVER_MAX_BYTES` 一致（5 MiB）。 */
export const COVER_MAX_BYTES = 5 * 1024 * 1024;

/** 用户取消了选择 —— **不是错误**，不该弹「上传失败」。 */
export class CancelledError extends Error {
  constructor() {
    super("已取消选择");
    this.name = "CancelledError";
  }
}

/** 从文件路径猜内容类型（客户端只能上报类型，不能指定 key）。 */
export function coverContentTypeOf(path: string): string {
  const lower = (path || "").toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

/** 选好的封面图（**还在本地**，尚未上传）。 */
export interface PickedCover {
  /** 本地临时路径 —— 用于预览 */
  path: string;
  /** 文件字节数 */
  size: number;
  /** 内容类型 */
  contentType: string;
  /** 原始文件名（上报给后端用于取扩展名） */
  fileName: string;
}

/**
 * 选一张封面图（**只选，不上传**）。
 *
 * ⚠️ **为什么分成两步**：对象标识（`coverKey`）是**后端签发**的 ——
 * 先向后端要一个上传地址，拿回 `coverKey`，再把文件 PUT 上去。
 * 顺序反了就没有 key 可用。
 */
export function pickCoverImage(): Promise<PickedCover> {
  return new Promise<PickedCover>((resolve, reject) => {
    uni.chooseImage({
      count: 1,
      sizeType: ["compressed"],
      sourceType: ["album", "camera"],
      success: (res) => {
        // ⚠️ `tempFiles` 的类型在不同端不一样（数组或单个）——
        // 这里统一成「取第一个」，不指望类型 narrowing。
        const files = res.tempFiles as unknown;
        const file = (Array.isArray(files) ? files[0] : files) as
          { size?: number; name?: string } | undefined;
        const path = res.tempFilePaths?.[0];
        if (!path) {
          reject(new Error("没有选中图片"));
          return;
        }
        const contentType = coverContentTypeOf(path);
        if (!ALLOWED_COVER_TYPES.includes(contentType)) {
          reject(new Error("封面图仅支持 JPG / PNG / WebP"));
          return;
        }
        const size = file?.size ?? 0;
        if (size > COVER_MAX_BYTES) {
          reject(new Error("封面图不能超过 5 MB"));
          return;
        }
        resolve({
          path,
          size,
          contentType,
          fileName:
            file?.name ??
            `cover${contentType === "image/png" ? ".png" : ".jpg"}`,
        });
      },
      fail: (error: unknown) => {
        const message = (error as { errMsg?: string })?.errMsg ?? "";
        if (message.includes("cancel")) {
          reject(new CancelledError());
          return;
        }
        reject(new Error(`选择图片失败：${message}`));
      },
    });
  });
}

/** 读本地文件 → ArrayBuffer。 */
async function readAsArrayBuffer(path: string): Promise<ArrayBuffer> {
  // ⚠️ **H5 与小程序的读文件方式不同**，这里按运行时能力分派。
  // `getFileSystemManager` 只在小程序端存在；H5 端 tempFilePaths 是 blob: URL。
  const fs = (
    uni as unknown as {
      getFileSystemManager?: () => {
        readFile: (options: {
          filePath: string;
          success: (result: { data: ArrayBuffer }) => void;
          fail: (error: unknown) => void;
        }) => void;
      };
    }
  ).getFileSystemManager;

  if (typeof fs === "function") {
    return new Promise<ArrayBuffer>((resolve, reject) => {
      fs().readFile({
        filePath: path,
        success: (result) => resolve(result.data),
        fail: (error: unknown) =>
          reject(new Error(`读取封面图失败：${String(error)}`)),
      });
    });
  }

  const response = await fetch(path);
  if (!response.ok) {
    throw new Error(`读取封面图失败（${response.status}）`);
  }
  return response.arrayBuffer();
}

/**
 * 把本地文件 PUT 到预签名地址。
 *
 * @param uploadUrl 后端签发的预签名 PUT 地址
 * @param path 本地临时路径
 * @param contentType 文件内容类型（**必须与签发时上报的一致** —— 它被签进了签名里）
 */
export async function uploadCoverToStorage(input: {
  uploadUrl: string;
  path: string;
  contentType: string;
}): Promise<void> {
  const body = await readAsArrayBuffer(input.path);
  await new Promise<void>((resolve, reject) => {
    uni.request({
      url: input.uploadUrl,
      method: "PUT",
      data: body,
      header: { "Content-Type": input.contentType },
      success: (res) => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve();
        } else {
          reject(new Error(`封面图上传失败（${res.statusCode}）`));
        }
      },
      fail: (error) =>
        reject(new Error(`封面图上传失败：${JSON.stringify(error)}`)),
    });
  });
}
