import { Injectable } from "@nestjs/common";
import type { UserEmergencyContact } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";

/**
 * 账号级紧急联系人的存储。
 *
 * **一人一行**（`user_id` 是主键）—— 「当前填的紧急联系人是谁」在账号层只有一份，
 * 报名时以本次填写为准覆盖它。
 *
 * **两列都是密文**：这个 repository **只搬运密文**，不做加密也不做解密 ——
 * 加解密由 `SecretCryptoService` 负责。搬运与加解密分开，
 * 是为了让「哪里加密」这件事在代码里只有一处答案。
 */
@Injectable()
export class EmergencyContactRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByUserId(userId: string): Promise<UserEmergencyContact | null> {
    return this.prisma.userEmergencyContact.findUnique({ where: { userId } });
  }

  /** 以本次填写为准写入（upsert）。 */
  async upsertByUserId(
    userId: string,
    data: { name: string; phone: string },
  ): Promise<UserEmergencyContact> {
    return this.prisma.userEmergencyContact.upsert({
      where: { userId },
      update: data,
      create: { userId, ...data },
    });
  }

  /** 用户是否存在（用来区分「没有这个人」与「这个人还没填紧急联系人」）。 */
  async userExists(userId: string): Promise<boolean> {
    const found = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    return found !== null;
  }
}
