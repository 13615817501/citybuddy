import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  decryptEmergencyContact,
  decryptHostContact,
  decryptPhone,
  encryptEmergencyContact,
  encryptHostContact,
  hashPhone,
} from "./phone-crypto";

/**
 * 敏感字段的加密服务 —— **主密钥的持有者**。
 *
 * **为什么单独一层**：`phone-crypto.ts` 里的函数是**纯函数**（主密钥由调用方传入），
 * 这样它可以被回填脚本、单测直接复用；而 Nest 的业务代码需要有人负责
 * 「从哪拿主密钥」与「密钥缺失时怎么办」—— 这件事只该有一个地方做。
 *
 * **不新增环境变量**：沿用 `0004a` 的 `PHONE_ENCRYPTION_KEY`。
 * 紧急联系人与手机号**用同一把主密钥**，但 HKDF 派生出**不同的子密钥**
 * （独立 salt + 独立 info，见 `phone-crypto.ts`）⇒ 两个数据域互不连坐。
 *
 * **为什么密钥缺失抛 500 而不是 400**：`envSchema` 已经挡了一道（缺失即启动失败），
 * 这里是兜底 —— 说明配置绕过了校验（比如单测里手动构造了 ConfigService）。
 * 这种情况对用户来说是「服务暂时不可用」，不是「你的请求有问题」。
 */
@Injectable()
export class SecretCryptoService {
  private readonly logger = new Logger(SecretCryptoService.name);

  constructor(private readonly config: ConfigService) {}

  /** 加密紧急联系人（姓名或电话）。 */
  encryptEmergencyContact(plain: string): string {
    return encryptEmergencyContact(plain, this.key());
  }

  /** 解密紧急联系人（姓名或电话）。 */
  decryptEmergencyContact(cipher: string): string {
    return decryptEmergencyContact(cipher, this.key());
  }

  /** 加密团长联系方式（手机号）—— 独立数据域，与手机号、紧急联系人各一把子密钥。 */
  encryptHostContact(plain: string): string {
    return encryptHostContact(plain, this.key());
  }

  /**
   * 解密团长联系方式。
   *
   * ⚠️ **调用方必须自己 catch** —— 密钥轮换后旧密文解不开。
   * 那是**运维事件**（要告警、要轮换密钥），不是用户事件 →
   * 上层应当降级成「尚未提供联系方式」，**不是**让接口 500。
   */
  decryptHostContact(cipher: string): string {
    return decryptHostContact(cipher, this.key());
  }

  /**
   * 解密**用户本人的手机号**（不是紧急联系人 —— 那是另一个数据域）。
   *
   * ⚠️ **调用方必须自己 catch** —— 密钥轮换后旧密文解不开。
   */
  decryptPhone(cipher: string): string {
    return decryptPhone(cipher, this.key());
  }

  /**
   * 手机号的确定性摘要 —— **按手机号精确查用户**靠它。
   *
   * ⚠️ 为什么查用户不能 `phone contains`：`users.phone` 存的是**密文**，
   * 每次加密的密文都不同（随机 IV）→ `contains` 匹配不上任何明文。
   * 唯一能对上的是**摘要**（同一个手机号 ⇒ 同一个摘要）。
   */
  hashPhone(plain: string): string {
    return hashPhone(plain, this.key());
  }

  /**
   * 主密钥。
   *
   * 缺失即抛错 —— **不返回空串**，否则下游会拿着空密钥「加密成功」，
   * 写进去的是一串永远解不开的乱码，而且**不报任何错**。
   */
  private key(): string {
    const key = this.config.get<string>("app.phoneEncryptionKey", "");
    if (!key) {
      this.logger.error("PHONE_ENCRYPTION_KEY 未配置");
      throw new InternalServerErrorException({
        code: "INTERNAL_ERROR",
        message: "服务暂时不可用，请稍后重试",
      });
    }
    return key;
  }
}
