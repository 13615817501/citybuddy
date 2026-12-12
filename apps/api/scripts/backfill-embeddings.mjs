/**
 * 补偿脚本 —— 给存量活动补 embedding 向量。
 *
 * 用途：
 *   ① 新增 embedding 管线后回填存量数据（`activities.embedding` 全是 NULL 的时期）
 *   ② 某些活动写向量失败后重跑（写失败的行 embedding 仍是 NULL，会被重新选中）
 *
 * 用法（必须用 tsx —— 本脚本 import 了 TS 模块）：
 *   pnpm --filter @citybuddy/api exec tsx scripts/backfill-embeddings.mjs
 *   cd apps/api && npx tsx scripts/backfill-embeddings.mjs
 *
 * 参数：
 *   --limit=N    只处理前 N 条活动（默认全部）
 *   --dry-run    只报告将要处理的活动，不调 AI 服务、不写库
 *   --force      连已有向量的活动一起重算（默认只处理 embedding IS NULL 的）
 *
 * 环境变量：AI_SERVICE_URL / AI_SERVICE_API_KEY / EMBEDDING_DIM（与主服务同一份）。
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Prisma } from "@prisma/client";
import configPkg from "@nestjs/config";
import { PrismaService } from "../src/prisma/prisma.service";
import { ActivityRepository } from "../src/modules/activity/activity.repository";
import {
  EmbeddingService,
  buildEmbeddingText,
} from "../src/modules/activity/embedding.service";

// 路径以脚本自身位置推算，不依赖 cwd —— 从仓库根或 apps/api 跑都一样。
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(SCRIPT_DIR, "..", "..", "..");

// 载入仓库根的 .env（脚本不进 Nest 容器，不会自动读 envFilePath）。
// 外部已导出的环境变量优先 —— loadEnvFile 会覆盖，这里先存后还原。
const ENV_FILE = join(REPO_ROOT, ".env");
if (existsSync(ENV_FILE)) {
  const external = { ...process.env };
  process.loadEnvFile(ENV_FILE);
  for (const [key, value] of Object.entries(external)) {
    if (value !== undefined) process.env[key] = value;
  }
}

// @nestjs/config 是 CJS 包，从 ESM 里用具名导入在部分 Node 版本下解析不到，
// 统一走 default interop。
const { ConfigService } = configPkg;

const args = process.argv.slice(2);
const argValue = (name) =>
  args.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=");

const dryRun = args.includes("--dry-run");
const force = args.includes("--force");
const limitRaw = argValue("limit");
const limit = limitRaw ? Number.parseInt(limitRaw, 10) : null;

/** 每批送给 AI 服务的文本条数（别一次塞太多，避免请求体过大）。 */
const BATCH_SIZE = 20;

/** 未指定 --limit 时的上限（避免漏写 limit 把全表拉进内存）。 */
const DEFAULT_LIMIT = 1_000_000;

if (limit !== null && (!Number.isInteger(limit) || limit <= 0)) {
  console.error(`--limit 需要是正整数，收到：${limitRaw}`);
  process.exit(1);
}

// 配置与服务：与主服务同一套逻辑（ConfigService 手动构造，脚本不进 Nest 容器）
const config = new ConfigService({
  app: {
    // ⚠️ 端口 8765 —— 与主服务同一份（`pnpm dev:ai` 起的 uvicorn 就是它）
    aiServiceUrl: process.env.AI_SERVICE_URL ?? "http://localhost:8765",
    aiServiceApiKey: process.env.AI_SERVICE_API_KEY ?? "",
  },
  EMBEDDING_DIM: process.env.EMBEDDING_DIM ?? "1024",
});

const prisma = new PrismaService();
const repository = new ActivityRepository(prisma);
const embedding = new EmbeddingService(config, repository);

console.log(
  `AI 服务：${config.get("app.aiServiceUrl")}　维度：${embedding.dim}　模式：${
    dryRun ? "dry-run（不调 AI、不写库）" : force ? "force（全部重算）" : "增量（只补 NULL）"
  }`,
);

/** 待处理活动。embedding 是 Unsupported 列，Prisma Client 读不了，用 raw SQL 取。 */
const rows = await prisma.$queryRaw(
  Prisma.sql`
    SELECT id, title, description, tags, category, district
    FROM activities
    ${force ? Prisma.empty : Prisma.sql`WHERE embedding IS NULL`}
    ORDER BY created_at ASC
    LIMIT ${limit ?? DEFAULT_LIMIT}
  `,
);

console.log(`待处理 ${rows.length} 条活动`);

if (dryRun) {
  for (const row of rows.slice(0, 3)) {
    console.log(`  ${row.id} -> ${buildEmbeddingText(row)}`);
  }
  console.log(`dry-run 结束：${rows.length} 条待补向量，未做任何写操作`);
  await prisma.$disconnect();
  process.exit(0);
}

let succeeded = 0;
let failed = 0;
const failedIds = [];

for (let offset = 0; offset < rows.length; offset += BATCH_SIZE) {
  const batch = rows.slice(offset, offset + BATCH_SIZE);
  const batchNo = Math.floor(offset / BATCH_SIZE) + 1;
  const texts = batch.map((row) => buildEmbeddingText(row));

  // 一批一次 HTTP 调用（不要在循环里逐条 await HTTP）
  const vectors = await embedding.embed(texts);
  if (!vectors) {
    failed += batch.length;
    failedIds.push(...batch.map((row) => row.id));
    console.error(`  批次 ${batchNo} 向量化失败，跳过 ${batch.length} 条`);
    continue;
  }

  for (let i = 0; i < batch.length; i++) {
    const row = batch[i];
    try {
      await repository.updateEmbedding(row.id, vectors[i]);
      succeeded += 1;
    } catch (error) {
      failed += 1;
      failedIds.push(row.id);
      console.error(
        `  写库失败 id=${row.id} error=${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  console.log(
    `  批次 ${batchNo} 完成（累计 成功 ${succeeded} / 失败 ${failed}）`,
  );
}

console.log(`\n回填完成：共 ${rows.length} 条，成功 ${succeeded} 条，失败 ${failed} 条`);
if (failedIds.length > 0) {
  console.log(`失败 id：${failedIds.join(", ")}`);
}

await prisma.$disconnect();
process.exit(failed > 0 ? 1 : 0);
