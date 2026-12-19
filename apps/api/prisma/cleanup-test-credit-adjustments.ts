/**
 * 清理**测试用的信用纠偏记录**（本地演示库专用）。
 *
 * ## 为什么需要它
 *
 * 运营台的「用户详情」抽屉会列出该用户的**全部**人工纠偏记录
 * （时间 / 绝对值 / 原因 / 有效期 / 操作人）。
 * e2e 与手工复现会在库里留下「复现用：临时抬分」「不不不」「e2e 测试纠偏」
 * 这类**测试文案**，演示截图时一眼就露馅 —— 而且「改了分但分数没变」
 * 的空记录（`77 → 77`）本身也没有审计价值。
 *
 * ⚠️ **只清测试脏数据，不清真记录** —— 判据有两条：
 *   1. **结构判据**：记录挂在一个 **e2e 造的账号**下
 *      （昵称形如 `用户71de` —— e2e 每次跑都用手机号后 4 位当昵称）；
 *   2. **文案判据**：原因里带测试标记（`e2e` / `冒烟` / `复现用` …）——
 *      这条能清掉「真人账号上被测试跑动过手」的记录。
 *
 * 两条都不命中 → **保留**（宁可漏删，不可错删：真人的纠偏原因是审计证据）。
 *
 * ## 为什么是脚本、不是迁移
 *
 * ⚠️ **它绝不能写成 Prisma migration** —— 迁移会在生产库上跑，
 * 而这是**本地演示库的一次性清理**，不是 schema 变更。
 *
 * ## 用法
 *
 * ```bash
 * pnpm db:cleanup-test-credit-adjustments          # 先看清单，确认后再删
 * pnpm db:cleanup-test-credit-adjustments --yes    # 直接删
 * ```
 *
 * ⚠️ **默认只打印不删** —— 删审计记录是不可逆的，得先看一眼。
 */

import { PrismaClient } from "@prisma/client";
import { loadRootEnv } from "../src/scripts/load-env";

loadRootEnv();

const prisma = new PrismaClient();

/**
 * e2e 造的 C 端账号 —— 昵称是 `用户` + 手机号后 4 位（十六进制或数字）。
 *
 * ⚠️ **种子用户不在这个形状里**（`想运动的小林` / `羽毛球搭子阿强` /
 * `运营小助手` / 三个官方俱乐部），所以命中的都是测试账号。
 */
const E2E_USER_NICKNAME = /^用户[0-9a-f]{4}$/;

/**
 * 原因里的测试标记。
 *
 * ⚠️ **要具体**：写成「调整」这种宽泛词会误伤真人的理由。
 */
const TEST_REASON_MARKERS = ["e2e", "E2E", "冒烟", "测试", "复现用"];

async function main(): Promise<void> {
  const shouldDelete = process.argv.includes("--yes");

  const adjustments = await prisma.creditAdjustment.findMany({
    include: {
      user: { select: { id: true, nickname: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  const records = await prisma.creditRecord.findMany({
    where: { source: "MANUAL" },
    select: {
      id: true,
      userId: true,
      scoreBefore: true,
      scoreAfter: true,
      reason: true,
      createdAt: true,
    },
  });

  /** 变动记录与纠偏记录**同一事务写入**，`created_at` 相同 —— 靠它配对。 */
  const recordByKey = new Map(
    records.map((row) => [`${row.userId}:${row.createdAt.getTime()}`, row]),
  );

  const victims = adjustments.filter((adjustment) => {
    const byUser = E2E_USER_NICKNAME.test(adjustment.user.nickname);
    const byReason = TEST_REASON_MARKERS.some((marker) =>
      adjustment.reason.includes(marker),
    );
    return byUser || byReason;
  });

  // 「改了分但分数没变」的空记录 —— 单独报出来（它们没有审计价值）
  const noChange = victims.filter((adjustment) => {
    const record = recordByKey.get(
      `${adjustment.userId}:${adjustment.createdAt.getTime()}`,
    );
    return record ? record.scoreBefore === record.scoreAfter : false;
  });

  console.log(`库里共有纠偏记录：${adjustments.length} 条`);
  console.log(`命中测试脏数据：${victims.length} 条`);
  console.log(`  其中「分数没变」的空记录：${noChange.length} 条`);
  for (const adjustment of victims) {
    const record = recordByKey.get(
      `${adjustment.userId}:${adjustment.createdAt.getTime()}`,
    );
    const before = record ? record.scoreBefore : "?";
    console.log(
      `  · ${adjustment.user.nickname} ${before} → ${adjustment.score} ` +
        `「${adjustment.reason}」（${adjustment.createdAt.toISOString()}）`,
    );
  }

  if (victims.length === 0) {
    console.log("没有要清理的纠偏记录 —— 结束。");
    await prisma.$disconnect();
    return;
  }

  if (!shouldDelete) {
    console.log("\n这是演练（没删）。确认无误后加 --yes 再跑一次。");
    await prisma.$disconnect();
    return;
  }

  const victimIds = victims.map((adjustment) => adjustment.id);

  // ⚠️ **对应的 MANUAL 变动记录也要删** —— 它带着同样的测试文案，
  // 留在 `credit_records` 里，C 端的「信用分变动历史」还是会露出测试文字。
  const doomedRecords = records.filter((row) => {
    // ① 与被删的纠偏记录**同一时刻**写入的那条（就是它）
    const paired = victims.some(
      (adjustment) =>
        adjustment.userId === row.userId &&
        adjustment.createdAt.getTime() === row.createdAt.getTime(),
    );
    if (paired) return true;
    // ② 原因带测试标记（真人账号上被测试跑动过手的）
    return TEST_REASON_MARKERS.some((marker) => row.reason.includes(marker));
  });

  const [deletedAdjustments] = await Promise.all([
    prisma.creditAdjustment.deleteMany({ where: { id: { in: victimIds } } }),
    prisma.creditRecord.deleteMany({
      where: { id: { in: doomedRecords.map((row) => row.id) } },
    }),
  ]);

  const after = await prisma.creditAdjustment.count();
  console.log(`\n已删除 ${deletedAdjustments.count} 条纠偏记录`);
  console.log(`已删除 ${doomedRecords.length} 条对应的变动记录`);
  console.log(`纠偏记录总数：${adjustments.length} → ${after}`);
  await prisma.$disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
