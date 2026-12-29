import { PrismaClient } from "@prisma/client";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  buildS3Client,
  ensureBucketWithPublicRead,
} from "../src/modules/storage/bucket";
import { loadRootEnv } from "../src/scripts/load-env";
import {
  parseManifest,
  planCoverAssignments,
  type SeedCoverAsset,
} from "./seed-cover-plan";

loadRootEnv();

const prisma = new PrismaClient();

/**
 * 装配**种子封面**：把仓库里的封面图上传到对象存储，并把对象标识写回种子活动。
 *
 * ## 幂等
 *
 * 对象 key 是**确定性**的（`activities/2026/01/{活动 id}.png`）⇒ 重跑覆盖同一个对象，
 * 不会产生孤儿对象、封面地址不变。
 *
 * ## 只更新，不新建、不删
 *
 * 沿用既有约定「seed 是 upsert」：只 `UPDATE` 清单里列出的那些活动；
 * 目标活动在库里不存在 ⇒ **跳过并告警**，**不凭空造活动**，也**不删任何行**。
 *
 * ## 三个 S3 地址的受众
 *
 * 这里用 `S3_ENDPOINT`（**服务端**可达的那个）连对象存储，
 * 公开地址由 `S3_PUBLIC_BASE_URL` 拼（浏览器读侧现算，脚本不写库）。
 * ⚠️ **绝不改写 URL 里的 host** —— SigV4 把 host 算进签名，改了必 403。
 */

/** 仓库根目录（脚本可能从仓库根跑，也可能从 `apps/api` 跑）。 */
function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

const REPO_ROOT = resolve(
  isDirectory(join(process.cwd(), "seed-assets"))
    ? process.cwd()
    : join(process.cwd(), "..", ".."),
);

const ASSETS_DIR = join(REPO_ROOT, "seed-assets");

/** 连接对象存储的重试次数与间隔（毫秒）—— 容器刚起时 MinIO 可能还没就绪。 */
const CONNECT_RETRIES = 5;
const CONNECT_RETRY_DELAY_MS = 2000;

function env(name: string, fallback = ""): string {
  const value = process.env[name];
  return value === undefined || value === "" ? fallback : value;
}

/**
 * 把一个错误描述成**人能看懂**的一行字。
 *
 * ⚠️ **为什么不能直接用 `error.message`**：S3 SDK 抛的连接类错误
 * **message 可能是空的**（信息在 `name` / `Code` 上）⇒ 直接打印会得到
 * 「seed-cover 失败：」这种**看不出根因**的日志（踩过：连不上对象存储时
 * 屏幕上只有一句冒号）。
 */
function describeError(error: unknown): string {
  // ⚠️ **AggregateError 要拆开看** —— SDK 把连接失败包成了 AggregateError，
  //    真正的原因（ECONNREFUSED 之类）在 `errors` 数组里。
  //    不拆的话打出来只有一句「AggregateError」，看不出根因（踩过）。
  const aggregate = error as { errors?: unknown[] };
  if (Array.isArray(aggregate?.errors) && aggregate.errors.length > 0) {
    return aggregate.errors.map((item) => describeError(item)).join(" / ");
  }
  if (error instanceof Error) {
    const code =
      (error as { Code?: string; name?: string }).Code ?? error.name ?? "Error";
    const message = error.message?.trim();
    return message ? `${code}: ${message}` : String(code);
  }
  return String(error);
}

/** 是不是「连不上」这类错误（值得重试）。 */
function isRetryable(error: unknown): boolean {
  const text = describeError(error);
  return [
    "ECONNREFUSED",
    "ECONNRESET",
    "ETIMEDOUT",
    "ENOTFOUND",
    "EAI_AGAIN",
    "socket hang up",
    "Connection closed",
    "timeout",
    "connect",
  ].some((needle) => text.includes(needle));
}

async function withRetry<T>(
  label: string,
  action: () => Promise<T>,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= CONNECT_RETRIES; attempt += 1) {
    try {
      return await action();
    } catch (error) {
      lastError = error;
      const message = describeError(error);
      if (!isRetryable(error) || attempt === CONNECT_RETRIES) break;
      console.warn(
        `seed-cover: ${label} 失败（第 ${attempt}/${CONNECT_RETRIES} 次）：${message} —— 重试`,
      );
      await new Promise((r) => setTimeout(r, CONNECT_RETRY_DELAY_MS));
    }
  }
  throw lastError;
}

async function main(): Promise<void> {
  const manifest = parseManifest(
    readFileSync(join(ASSETS_DIR, "manifest.json"), "utf8"),
  );

  // ---- 对象存储客户端（**服务端地址**） ----------------------------------
  const endpoint = env("S3_ENDPOINT");
  const bucket = env("S3_BUCKET", "citybuddy");
  if (!endpoint) {
    throw new Error(
      "S3_ENDPOINT 未设置 —— 种子封面需要连对象存储（本地是 http://localhost:9000）",
    );
  }
  const s3 = buildS3Client({
    endpoint,
    region: env("S3_REGION", "us-east-1"),
    forcePathStyle: env("S3_FORCE_PATH_STYLE", "true") === "true",
    accessKeyId: env("S3_ACCESS_KEY"),
    secretAccessKey: env("S3_SECRET_KEY"),
  });

  await withRetry("建桶", () =>
    ensureBucketWithPublicRead(s3, bucket, {
      log: (message) => console.log(`seed-cover: ${message}`),
      warn: (message) => console.warn(`seed-cover: ${message}`),
    }),
  );

  // ---- 装配计划（只处理清单里列出的、且库里确实存在的活动） --------------
  const activityIds = manifest.assets.map((asset) => asset.activityId);
  const existing = await prisma.activity.findMany({
    where: { id: { in: activityIds } },
    select: { id: true },
  });
  const existingIds = new Set(existing.map((row) => row.id));
  const plan = planCoverAssignments(
    manifest.assets as SeedCoverAsset[],
    existingIds,
  );

  for (const skipped of plan.skipped) {
    console.warn(
      `seed-cover: 跳过「${skipped.title}」(${skipped.activityId}) —— ${skipped.reason}`,
    );
  }
  if (plan.assignments.length === 0) {
    console.log("seed-cover: 清单里的活动在库里都不存在，没有可装配的封面");
    return;
  }

  // ---- 逐条上传 + 写库 ---------------------------------------------------
  for (const assignment of plan.assignments) {
    const bytes = readFileSync(join(ASSETS_DIR, assignment.file));
    await withRetry(`上传 ${assignment.file}`, () =>
      s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: assignment.coverKey,
          Body: bytes,
          ContentType: assignment.contentType,
        }),
      ),
    );

    const updated = await prisma.activity.updateMany({
      where: { id: assignment.activityId },
      data: { coverKey: assignment.coverKey },
    });
    if (updated.count !== 1) {
      console.warn(
        `seed-cover: 活动 ${assignment.activityId} 没能更新（count=${updated.count}）`,
      );
      continue;
    }
    console.log(
      `seed-cover: 已绑定 ${assignment.category}「${assignment.title}」 → ${assignment.coverKey}`,
    );
  }

  console.log(
    `seed-cover 完成：${plan.assignments.length} 条封面已装配，${plan.skipped.length} 条跳过`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(`seed-cover 失败：${describeError(error)}`);
    console.error(
      "（对象存储不可用时这是**非致命**的一步：整套系统照常启动，页面上缺失的封面会落到设计系统内的渐变占位图）",
    );
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
