import { PrismaClient } from "@prisma/client";
import { loadRootEnv } from "../src/scripts/load-env";

/**
 * 校验「种子封面真的装上了」—— **两件事都要成立**：
 *
 * 1. **库里至少一条种子活动带封面标识**（`cover_key` 不为空）；
 * 2. 那个对象的**公开地址能取回图片**（GET 200 + 内容类型是图片）。
 *
 * ⚠️ **为什么不能只看第 1 条**：库里存了 key 但对象没上传成功
 * （对象存储不可用、桶策略没生效、key 拼错）⇒ 页面上就是一张裂图。
 * 只查库等于「查一个我们自己写的字段」，证明不了任何事。
 *
 * ⚠️ **为什么放在 `prisma/` 而不是 `scripts/`**：`scripts/` 下的 TS 不进
 * typecheck 的 program（`tsconfig.json` 只 include `src` / `test` / `prisma`）
 * ⇒ 放那儿就**没有类型检查**。放 `prisma/` 才有（且与其它种子脚本住一起）。
 *
 * 用法：
 *   pnpm --filter @citybuddy/api exec tsx prisma/verify-seed-covers.ts
 */

loadRootEnv();

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const rows = await prisma.activity.findMany({
    where: { coverKey: { not: null } },
    select: { id: true, title: true, coverKey: true },
    orderBy: { scheduledAt: "asc" },
  });

  if (rows.length === 0) {
    console.error(
      "❌ 库里没有任何活动带封面标识 —— 装配脚本没跑，或跑失败了（看 db-init 的日志）",
    );
    process.exit(1);
  }

  const base = (process.env.S3_PUBLIC_BASE_URL ?? "").replace(/\/+$/, "");
  if (!base) {
    console.error("❌ S3_PUBLIC_BASE_URL 未设置 —— 公开地址拼不出来");
    process.exit(1);
  }

  let readable = 0;
  for (const row of rows) {
    const url = `${base}/${row.coverKey}`;
    let status = 0;
    let contentType = "";
    try {
      const response = await fetch(url);
      status = response.status;
      contentType = response.headers.get("content-type") ?? "";
    } catch (error) {
      contentType = `请求失败：${
        error instanceof Error ? error.message : String(error)
      }`;
    }
    const ok = status === 200 && contentType.startsWith("image/");
    if (ok) readable += 1;
    console.log(
      `${ok ? "✅" : "❌"} ${row.title} → ${url} （${status} ${contentType}）`,
    );
  }

  if (readable === 0) {
    console.error("❌ 没有一个封面对象能取回");
    process.exit(1);
  }
  console.log(`✅ ${readable}/${rows.length} 个种子封面可读`);
}

main()
  .catch((error: unknown) => {
    console.error(
      `校验失败：${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  })
  .finally(() => void prisma.$disconnect());
