/**
 * 清理**发起人报名自己活动**的脏数据（本地演示库专用）。
 *
 * ## 为什么需要它
 *
 * 2026-12-22 修了「发起人不能报名自己的活动」这个漏洞（后端 409
 * `HOST_CANNOT_ENROLL_SELF`）。修之前，系统**允许**团长报名自己的局 ——
 * 于是本地库里可能已经积了这种记录。
 *
 * ## 删什么 / 不删什么
 *
 * - **只删**满足 `enrollments.user_id = activities.host_id` 的**报名记录**
 *   （结构化条件，**不按标题/昵称匹配** ⇒ 绝不会误删真实报名数据）；
 * - 连带删掉它们占用的名额（`activities.enrolled_count` 减回去）；
 * - **不删**任何其他报名记录、任何活动、任何用户。
 *
 * ## 默认 dry-run
 *
 * ⚠️ **默认只打印不删** —— 删数据是不可逆的，得先看一眼。
 *
 * ## 用法
 *
 * ```bash
 * pnpm --filter @citybuddy/api clean:self-enrollments        # 只看清单
 * pnpm --filter @citybuddy/api clean:self-enrollments -- --yes  # 真删
 * ```
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const shouldDelete = process.argv.includes("--yes");

/**
 * ⚠️ **用一条 JOIN 查**（而不是 Prisma 的嵌套 where ——
 * 嵌套 where 表达不了「两列相等」：`e.user_id = a.host_id`）。
 */
const selfEnrollments = await prisma.$queryRaw`
  SELECT e.id, e.user_id, e.activity_id, e.status, e.created_at,
         u.nickname, a.title, a.enrolled_count
  FROM enrollments e
  JOIN activities a ON a.id = e.activity_id
  JOIN users u ON u.id = e.user_id
  WHERE e.user_id = a.host_id
  ORDER BY e.created_at DESC
`;

console.log(
  `发起人报名自己活动的记录：${selfEnrollments.length} 条` +
    (shouldDelete ? "（将删除）" : "（dry-run，不删）"),
);
for (const row of selfEnrollments) {
  console.log(
    `  · ${row.title}｜报名人=${row.nickname}（同时是团长）｜status=${row.status}｜${row.created_at.toISOString()}`,
  );
}

if (!shouldDelete) {
  console.log("\n加 --yes 才会真删。");
} else if (selfEnrollments.length > 0) {
  // ① 连带把占用的名额减回去（**只减这几条**）
  for (const row of selfEnrollments) {
    await prisma.$executeRaw`
      UPDATE activities
      SET enrolled_count = GREATEST(enrolled_count - 1, 0)
      WHERE id = ${row.activity_id}::uuid
    `;
  }
  // ② 删报名记录
  const ids = selfEnrollments.map((row) => row.id);
  const deleted = await prisma.enrollment.deleteMany({ where: { id: { in: ids } } });
  console.log(`\n已删除 ${deleted.count} 条自报名记录，并退回对应名额。`);
} else {
  console.log("\n没有需要清理的记录。");
}

await prisma.$disconnect();
