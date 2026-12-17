/**
 * 手机号加密回填脚本。
 *
 * **背景**：`users.phone` 在加列之前存的是**明文**（开发期种子数据）。
 * 本 change 之后它存的是**密文**，唯一性改由 `users.phone_hash`（HMAC 摘要）承担。
 * 这个脚本把存量明文加密写回并补上摘要。
 *
 * **幂等**：已经是 `v1.` 开头的密文直接跳过 —— 连跑两次结果一致。
 *
 * **它是应用层脚本，不是 DDL** —— 项目约定禁止手写 `ALTER TABLE`，
 * 但数据回填是业务逻辑，走 Prisma client 是对的。
 *
 * 用法：`pnpm db:backfill-phone`
 */

import { PrismaClient } from "@prisma/client";
import {
  decryptPhone,
  encryptPhone,
  hashPhone,
  isEncryptedPhone,
} from "../src/common/crypto/phone-crypto";
import { loadRootEnv } from "../src/scripts/load-env";

loadRootEnv();

const prisma = new PrismaClient();

function requireKey(): string {
  const key = process.env.PHONE_ENCRYPTION_KEY ?? "";
  if (!key) {
    throw new Error(
      "缺少 PHONE_ENCRYPTION_KEY —— 回填需要它来加密手机号。" +
        "生成：node -e \"console.log(require('crypto').randomBytes(32).toString('base64'))\"",
    );
  }
  return key;
}

async function main(): Promise<void> {
  const key = requireKey();
  const users = await prisma.user.findMany({
    where: { phone: { not: null } },
    select: { id: true, phone: true, phoneHash: true },
  });

  let encrypted = 0;
  let skipped = 0;

  for (const user of users) {
    const current = user.phone;
    if (!current) continue;

    // 已经是密文 —— 幂等跳过
    if (isEncryptedPhone(current)) {
      skipped += 1;
      // 摘要缺失（例如加列后手工插过数据）时补上。
      // **摘要必须是对明文算的** —— 密文算出来的摘要与登录流程对不上，
      // 所以这里先解回明文再算。
      if (!user.phoneHash) {
        const plain = decryptPhone(current, key);
        await prisma.user.update({
          where: { id: user.id },
          data: { phoneHash: hashPhone(plain, key) },
        });
      }
      continue;
    }

    await prisma.user.update({
      where: { id: user.id },
      data: {
        phone: encryptPhone(current, key),
        phoneHash: hashPhone(current, key),
      },
    });
    encrypted += 1;
  }

  console.log(
    `回填完成：加密 ${encrypted} 个，跳过（已是密文）${skipped} 个，共 ${users.length} 个有手机号`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => void prisma.$disconnect());
