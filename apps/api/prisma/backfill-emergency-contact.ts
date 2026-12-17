/**
 * 紧急联系人加密回填脚本（0004b）。
 *
 * **背景**：`enrollments.emergency_contact_name` / `emergency_contact_phone`
 * 在这次改动之前存的是**明文**（开发期种子数据）—— 列注释写着「加密存储」，
 * 但代码写进去的就是明文。本 change 之后两列都是密文。
 *
 * 这个脚本做两件事：
 * 1. 把 `enrollments` 里的明文姓名与电话加密写回；
 * 2. 按每个用户的**最近一次报名**播种账号级记录 `user_emergency_contacts`
 *    （「当前填的紧急联系人是谁」在账号层落点，见 design.md D2）。
 *
 * **幂等**：已经是 `v1.` 开头的密文直接跳过；账号级记录已存在就不覆盖 ——
 * 连跑两次结果一致（第二次不改任何行）。
 *
 * **它是应用层脚本，不是 DDL** —— 项目约定禁止手写 `ALTER TABLE`，
 * 但数据回填是业务逻辑，走 Prisma client 是对的。
 *
 * 用法：`pnpm db:backfill-emergency-contact`
 */

import { PrismaClient } from "@prisma/client";
import {
  decryptEmergencyContact,
  encryptEmergencyContact,
  isEncryptedSecret,
} from "../src/common/crypto/phone-crypto";
import { loadRootEnv } from "../src/scripts/load-env";

loadRootEnv();

const prisma = new PrismaClient();

function requireKey(): string {
  const key = process.env.PHONE_ENCRYPTION_KEY ?? "";
  if (!key) {
    throw new Error(
      "缺少 PHONE_ENCRYPTION_KEY —— 回填需要它来加密紧急联系人。" +
        "生成：node -e \"console.log(require('crypto').randomBytes(32).toString('base64'))\"",
    );
  }
  return key;
}

async function main(): Promise<void> {
  const key = requireKey();

  // 按创建时间倒序 —— 这样「每个用户的最近一次报名」= 第一次遇到该用户的那条
  const enrollments = await prisma.enrollment.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      userId: true,
      emergencyContactName: true,
      emergencyContactPhone: true,
    },
  });

  let encryptedRows = 0;
  let skippedRows = 0;
  /** 每个用户最近一次报名的紧急联系人（明文） —— 用来播种账号级记录。 */
  const latestByUser = new Map<string, { name: string; phone: string }>();

  for (const enrollment of enrollments) {
    // 解回明文：密文就直接解，明文就原样用
    const namePlain = isEncryptedSecret(enrollment.emergencyContactName)
      ? decryptEmergencyContact(enrollment.emergencyContactName, key)
      : enrollment.emergencyContactName;
    const phonePlain = isEncryptedSecret(enrollment.emergencyContactPhone)
      ? decryptEmergencyContact(enrollment.emergencyContactPhone, key)
      : enrollment.emergencyContactPhone;

    if (!latestByUser.has(enrollment.userId)) {
      latestByUser.set(enrollment.userId, {
        name: namePlain,
        phone: phonePlain,
      });
    }

    const data: {
      emergencyContactName?: string;
      emergencyContactPhone?: string;
    } = {};
    if (!isEncryptedSecret(enrollment.emergencyContactName)) {
      data.emergencyContactName = encryptEmergencyContact(namePlain, key);
    }
    if (!isEncryptedSecret(enrollment.emergencyContactPhone)) {
      data.emergencyContactPhone = encryptEmergencyContact(phonePlain, key);
    }

    if (Object.keys(data).length === 0) {
      skippedRows += 1;
      continue;
    }

    await prisma.enrollment.update({ where: { id: enrollment.id }, data });
    encryptedRows += 1;
  }

  // ---- 播种账号级记录（已存在的不覆盖 —— 幂等）
  let seeded = 0;
  let existing = 0;
  for (const [userId, contact] of latestByUser) {
    const found = await prisma.userEmergencyContact.findUnique({
      where: { userId },
      select: { userId: true },
    });
    if (found) {
      existing += 1;
      continue;
    }
    await prisma.userEmergencyContact.create({
      data: {
        userId,
        name: encryptEmergencyContact(contact.name, key),
        phone: encryptEmergencyContact(contact.phone, key),
      },
    });
    seeded += 1;
  }

  console.log(
    `回填完成：报名记录加密 ${encryptedRows} 条，跳过（已是密文）${skippedRows} 条；` +
      `账号级紧急联系人播种 ${seeded} 条，已存在 ${existing} 条`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => void prisma.$disconnect());
