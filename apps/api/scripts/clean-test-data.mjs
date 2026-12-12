/**
 * 清理调试台演示用的**测试脏数据**（用户 2026-12-10 指令）。
 *
 * ## 删什么
 *
 * | 标记                    | 是什么                        | 删？ |
 * | ----------------------- | ----------------------------- | ---- |
 * | `官方冷启验证`          | smoke 脚本造的官方局（0007c）  | ✅   |
 * | `e2e 官方局`            | e2e 每轮造的官方局（0007c）    | ✅   |
 * | `e2e 导出测试活动`      | e2e 造的导出测试活动          | ✅   |
 * | `e2e 调试局`            | e2e 造的调试局                | ✅   |
 * | `冒烟封面图`            | 封面图直传冒烟测试产物（0005a）| ✅   |
 * | `含e2e违禁词的标题`      | T2 用例造的活动（**自建自用**）| ✅   |
 *
 * ⚠️ **T2 敏感词闭环用例不依赖库里的存量** —— 它每次自己新建一条活动
 * （见 `tests/e2e/b02-admin-console.spec.ts` 的 `createRes`），所以删存量安全。
 *
 * ## 不删什么
 *
 * - **种子的真实活动**（周六滨江羽毛球新手局等）；
 * - **用户真实发起的活动**（标题里没有这些标记的）。
 *
 * ## 连带删除
 *
 * 活动被删 → 它的报名记录会悬空（外键 `onDelete`）→ 一起删。
 * 评价与信用分随报名记录走。
 *
 * ⚠️ **匹配日志（`match_logs`）里的脏 query 也清** —— 那是 e2e / smoke
 * 打出来的，调试台历史列表里满屏都是它们（用户指令：前端清洗 + 库也清）。
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

/**
 * 活动标题里的测试标记。
 *
 * ⚠️ **按用户 2026-12-11 指令**：`冒烟` 与 `e2e` 两类标记全覆盖
 * （此前只列了具体词组，漏了「冒烟封面图」之外的其它冒烟产物）。
 */
const ACTIVITY_MARKERS = [
  "冒烟",
  "e2e",
  "官方冷启验证",
  "含e2e违禁词的标题",
];

/** 匹配日志 query 里的测试标记。 */
const LOG_MARKERS = ["官方冷启验证", "e2e", "冒烟"];

const activities = await prisma.activity.findMany({
  where: { OR: ACTIVITY_MARKERS.map((m) => ({ title: { contains: m } })) },
  select: { id: true, title: true },
});
const ids = activities.map((a) => a.id);

const enrollments = ids.length
  ? await prisma.enrollment.findMany({ where: { activityId: { in: ids } } })
  : [];
const enrollmentIds = enrollments.map((e) => e.id);

console.log(`待删活动 ${activities.length} 条 · 连带报名 ${enrollments.length} 条`);

// 报名记录先删（评价等随外键级联）
if (enrollmentIds.length > 0) {
  await prisma.enrollment.deleteMany({ where: { id: { in: enrollmentIds } } });
}
if (ids.length > 0) {
  await prisma.activity.deleteMany({ where: { id: { in: ids } } });
}

const logs = await prisma.matchLog.findMany({
  where: { OR: LOG_MARKERS.map((m) => ({ query: { contains: m } })) },
  select: { id: true },
});
if (logs.length > 0) {
  await prisma.matchLog.deleteMany({
    where: { id: { in: logs.map((l) => l.id) } },
  });
}
console.log(`待删匹配日志 ${logs.length} 条`);

console.log("剩余活动:", await prisma.activity.count());
console.log("剩余匹配日志:", await prisma.matchLog.count());

await prisma.$disconnect();
