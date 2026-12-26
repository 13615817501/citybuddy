import { Injectable, NotFoundException } from "@nestjs/common";
import { Logger } from "@nestjs/common";
import type { EmergencyContact } from "@citybuddy/shared";
import { SecretCryptoService } from "../../common/crypto/secret-crypto.service";
import { EmergencyContactRepository } from "./emergency-contact.repository";

/**
 * 紧急联系人 —— **仅本人与平台可见**。
 *
 * **可见性只有两条路**（design.md D3）：
 * 1. `mine()` —— 本人回读自己的（userId 来自令牌，不来自请求参数）；
 * 2. `forPlatform()` —— 平台按用户查（调用方必须已经过了角色守卫）。
 *
 * 其余任何路径都拿不到明文 —— 报名记录里那份是**掩码 + 姓名默认不带**。
 */
@Injectable()
export class EmergencyContactService {
  private readonly logger = new Logger(EmergencyContactService.name);

  constructor(
    private readonly repository: EmergencyContactRepository,
    private readonly crypto: SecretCryptoService,
  ) {}

  /**
   * 本人回读自己的紧急联系人。
   *
   * 没有填过 ⇒ 404 `EMERGENCY_CONTACT_NOT_FOUND` ——
   * **不返回空对象**：空对象分不清「还没填」与「填了但没有」，前端会瞎猜。
   */
  async mine(userId: string): Promise<EmergencyContact> {
    const row = await this.repository.findByUserId(userId);
    if (!row) {
      throw new NotFoundException({
        code: "EMERGENCY_CONTACT_NOT_FOUND",
        message: "你还没有填写紧急联系人",
      });
    }
    return this.decrypt(row.name, row.phone);
  }

  /**
   * 本人设置 / 更新紧急联系人。
   *
   * **以本次填写为准**（主规格 E2「修改已保存的紧急联系人 → 以本次填写为准」）。
   * 库里存的是密文，返回给本人的是明文。
   */
  async save(
    userId: string,
    input: { name: string; phone: string },
  ): Promise<EmergencyContact> {
    const row = await this.repository.upsertByUserId(userId, {
      name: this.crypto.encryptEmergencyContact(input.name),
      phone: this.crypto.encryptEmergencyContact(input.phone),
    });
    return this.decrypt(row.name, row.phone);
  }

  /**
   * 平台按用户查紧急联系人。
   *
   * **调用方必须已经过了角色守卫**（`operator` / `admin`）——
   * 这条方法本身不做角色判断，角色判断在控制器那一层。
   *
   * 「没有这个人」与「这个人还没填」是**两个不同的 404**：
   * 前者说明数据不对，后者说明用户还没填 —— 混成一个码，排查时会绕半天。
   */
  async forPlatform(userId: string): Promise<EmergencyContact> {
    const row = await this.repository.findByUserId(userId);
    if (!row) {
      const exists = await this.repository.userExists(userId);
      if (!exists) {
        throw new NotFoundException({
          code: "USER_NOT_FOUND",
          message: "用户不存在",
        });
      }
      throw new NotFoundException({
        code: "EMERGENCY_CONTACT_NOT_FOUND",
        message: "该用户还没有填写紧急联系人",
      });
    }
    return this.decrypt(row.name, row.phone);
  }

  /**
   * 已保存的紧急联系人（**明文**）—— 报名路径「复用已保存的」时用。
   *
   * **与 `mine()` 的区别**：`mine()` 是「本人回读」，没存过就抛 404；
   * 报名路径要的是「**没有就是 null**」—— 报名还没发生，
   * 不该因为「还没填过紧急联系人」就抛一个 404。
   *
   * 返回**明文**：报名路径拿到后仍然走 {@link encryptContact} 加密 ——
   * 加解密只有 `SecretCryptoService` 一个入口，绝不出现「某个调用点忘了加密」。
   */
  async saved(userId: string): Promise<{ name: string; phone: string } | null> {
    const row = await this.repository.findByUserId(userId);
    if (!row) {
      return null;
    }
    return this.decrypt(row.name, row.phone);
  }

  /**
   * 加密一对紧急联系人字段 —— 给报名路径用（写报名快照）。
   *
   * **为什么报名路径不自己加密**：加解密只该有一个入口
   * （`SecretCryptoService`），否则迟早出现「某个调用点忘了加密」。
   */
  encryptContact(input: { name: string; phone: string }): {
    name: string;
    phone: string;
  } {
    return {
      name: this.crypto.encryptEmergencyContact(input.name),
      phone: this.crypto.encryptEmergencyContact(input.phone),
    };
  }

  /** 解密一对紧急联系人字段 —— 给报名路径用（本人视角回读报名快照的姓名）。 */
  decryptContact(cipher: { name: string; phone: string }): {
    name: string;
    phone: string;
  } {
    return this.decrypt(cipher.name, cipher.phone);
  }

  /**
   * 只解密姓名 —— 报名列表回读「报名当时的联系人姓名」用。
   *
   * **只解密需要的那个字段**：报名记录里的电话**在任何视角下都不给明文**，
   * 连本人视角也一样（主规格 E2），所以没必要解密它。
   *
   * ⚠️ **解不开时返回 `null`，不抛**（2026-12-26 修）——
   * 密文解不开有两种原因：**密钥轮换**、密文损坏。
   * ⚠️ **一行解不开，不该让整个列表挂掉** ——
   * 之前这里直接抛 ⇒ `GET /enrollments/mine` 整个 500 ⇒
   * 个人中心**整页**显示「服务暂时不可用」，
   * 连带「我参与的」里其它**正常**的报名也一起看不到。
   * ⇒ 口径与 `hostContactPhone` 一致：**解不开 = 「尚未提供」= `null`**
   * （见 `activity.service.ts` 的 `host-contact-decrypt-failed`）。
   */
  decryptContactName(cipher: string): string | null {
    try {
      return this.crypto.decryptEmergencyContact(cipher);
    } catch (error: unknown) {
      // ⚠️ **日志里不写密文**，只写原因（够运维定位）。
      this.logger.error(
        `enrollment-contact-name-decrypt-failed ` +
          `reason=${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }

  private decrypt(name: string, phone: string): EmergencyContact {
    return {
      name: this.crypto.decryptEmergencyContact(name),
      phone: this.crypto.decryptEmergencyContact(phone),
    };
  }
}
