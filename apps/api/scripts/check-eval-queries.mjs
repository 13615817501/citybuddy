/**
 * 校验评测集里的 activityId 都真实存在于库中。
 * 用法：pnpm --filter @citybuddy/api eval:check
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

// 路径以脚本自身位置推算，不依赖 cwd
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(SCRIPT_DIR, "..", "..", "..");

const prisma = new PrismaClient();
const data = JSON.parse(
  readFileSync(join(REPO_ROOT, "evals", "queries.json"), "utf8"),
);

const allIds = data.queries.flatMap((q) => q.expectedActivityIds);
const found = await prisma.activity.findMany({
  where: { id: { in: allIds } },
  select: { id: true, title: true, status: true },
});
const map = new Map(found.map((a) => [a.id, a]));

let bad = 0;
for (const q of data.queries) {
  for (const id of q.expectedActivityIds) {
    const a = map.get(id);
    if (!a) {
      console.log(`  x ${q.id} -> ${id} 不存在`);
      bad++;
    } else {
      console.log(`  v ${q.id} -> ${a.title} [${a.status}]`);
    }
  }
}
const empty = data.queries.filter((q) => !q.expectedActivityIds.length);
console.log(
  `\nqueries=${data.queries.length}  有期望=${data.queries.length - empty.length}  期望为空=${empty.length}  无效ID=${bad}`,
);

await prisma.$disconnect();
process.exit(bad === 0 ? 0 : 1);
