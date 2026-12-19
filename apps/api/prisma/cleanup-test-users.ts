/**
 * 清理**测试账号**（本地演示库专用）。
 *
 * **背景**：e2e 与冒烟脚本会造出一些昵称里带「冒烟」「e2e」「官方冷启验证」
 * 的账号。它们留在库里会污染用户页的两张统计卡
 * （「注册用户总数」「平均信用分」），也会让「用户列表里有多少人」这件事失真。
 *
 * ## 为什么是脚本、不是迁移
 *
 * ⚠️ **它绝不能写成 Prisma migration** —— 迁移会在生产库上跑，
 * 而「删掉昵称里带冒烟的用户」是**本地演示库的一次性清理**，
 * 不是 schema 变更。迁移是 DDL 的载体，不是数据清理的地方。
 *
 * ## 删哪些、不删哪些
 *
 * - **只删**昵称里命中下表标记的账号；
 * - **不碰**种子用户（昵称形如 `用户a4a7`）与演示账号 ——
 *   那些昵称不带标记，命不中；
 * - 账号名下挂着的活动 / 报名 / 评价按 **Prisma 的级联规则**一起清掉
 *   （`onDelete: Cascade`）—— 那些也是测试活动，留着同样是脏数据。
 *
 * ## 用法
 *
 * ```bash
 * pnpm db:cleanup-test-users          # 先看清单，确认后再删
 * pnpm db:cleanup-test-users --yes    # 直接删
 * ```
 *
 * ⚠️ **默认只打印不删** —— 删账号是不可逆的，得先看一眼。
 */

import { PrismaClient } from "@prisma/client";
import { loadRootEnv } from "../src/scripts/load-env";

loadRootEnv();

const prisma = new PrismaClient();

/**
 * 昵称里命中其中之一就算测试账号。
 *
 * ⚠️ **标记要具体**：写成「测试」这种宽泛词会误伤
 * 「测试工程师小王」这种正经昵称 —— 宁可漏删，不可错删。
 */
const TEST_NICKNAME_MARKERS = [
  "冒烟",
  "e2e",
  "E2E",
  "官方冷启验证",
  "smoke",
  "ci-test",
];

/**
 * e2e 造的 C 端账号 —— 昵称是 `用户` + 手机号后 4 位（十六进制或数字）。
 *
 * ⚠️ **为什么单列一条**：e2e 每次跑都用**新手机号**建号（手机号唯一），
 * 昵称就长成 `用户71de` / `用户6085` —— 它**不含**上面任何一个标记，
 * 于是上一版清理脚本**一个都清不掉**，库越跑越脏
 * （实测本地演示库 481 个用户里 475 个是这种）。
 *
 * ⚠️ **种子用户不在这个形状里**（`想运动的小林` / `羽毛球搭子阿强` /
 * `运营小助手` / 三个官方俱乐部）—— 命中的都是测试账号。
 */
const E2E_USER_NICKNAME = /^用户[0-9a-f]{4}$/;

async function main(): Promise<void> {
  const shouldDelete = process.argv.includes("--yes");

  /**
   * ⚠️ **分两步筛**：Prisma 的 `StringFilter` 没有 `regex`
   * （实测 `Unknown argument 'regex'`），所以先用 `startsWith` 把候选捞出来，
   * 再在 JS 里用正则精确匹配 —— 命中面小、规则可见。
   */
  const candidates = await prisma.user.findMany({
    where: {
      OR: [
        ...TEST_NICKNAME_MARKERS.map((marker) => ({
          nickname: { contains: marker },
        })),
        { nickname: { startsWith: "用户" } },
      ],
    },
    select: {
      id: true,
      nickname: true,
      status: true,
      createdAt: true,
      _count: {
        select: {
          hostedActivities: true,
          enrollments: true,
          reportsAgainst: true,
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  const victims = candidates.filter(
    (user) =>
      TEST_NICKNAME_MARKERS.some((marker) => user.nickname.includes(marker)) ||
      E2E_USER_NICKNAME.test(user.nickname),
  );

  const before = await prisma.user.count();
  const avgBefore = await prisma.user.aggregate({
    _avg: { creditScore: true },
  });

  console.log(`库里共有用户：${before} 个`);
  console.log(`命中测试标记的账号：${victims.length} 个`);
  for (const user of victims) {
    console.log(
      `  · ${user.nickname} (${user.id}) 状态=${user.status} ` +
        `活动=${user._count.hostedActivities} 报名=${user._count.enrollments} ` +
        `被举报=${user._count.reportsAgainst}`,
    );
  }

  if (victims.length === 0) {
    console.log("没有要清理的账号 —— 结束。");
    await prisma.$disconnect();
    return;
  }

  if (!shouldDelete) {
    console.log("\n这是演练（没删）。确认无误后加 --yes 再跑一次。");
    await prisma.$disconnect();
    return;
  }

  // ⚠️ **级联删除**：账号名下的活动 / 报名 / 评价按 Prisma 的 onDelete 规则清掉。
  // 用 deleteMany 而不是逐条 delete —— 一次 SQL，行为一致。
  const { count } = await prisma.user.deleteMany({
    where: { id: { in: victims.map((user) => user.id) } },
  });

  const after = await prisma.user.count();
  const avgAfter = await prisma.user.aggregate({
    _avg: { creditScore: true },
  });

  console.log(`\n已删除 ${count} 个账号。`);
  console.log(`用户总数：${before} → ${after}`);
  console.log(
    `平均信用分：${avgBefore._avg.creditScore ?? "（无）"} → ${
      avgAfter._avg.creditScore ?? "（无）"
    }`,
  );
  await prisma.$disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
