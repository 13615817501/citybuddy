import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Enrollment } from "@citybuddy/shared";
import { EmergencyContactService } from "../emergency-contact/emergency-contact.service";
import {
  EnrollmentRepository,
  type EnrollmentRow,
} from "./enrollment.repository";
import type { CreateEnrollmentDto } from "./dto/enrollment.dto";

/** 暗号词库 —— 平台不索取微信号，线下靠暗号相认。 */
const SECRET_CODE_POOL: ReadonlyArray<{
  phrase: string;
  kind: "OUTFIT" | "ITEM" | "ACTION";
}> = [
  { phrase: "红色外套", kind: "OUTFIT" },
  { phrase: "黄色帽子", kind: "OUTFIT" },
  { phrase: "白色帆布鞋", kind: "OUTFIT" },
  { phrase: "黑色双肩包", kind: "ITEM" },
  { phrase: "蓝色保温杯", kind: "ITEM" },
  { phrase: "一束向日葵", kind: "ACTION" },
  { phrase: "挥手三次", kind: "ACTION" },
  { phrase: "先说「好巧」", kind: "ACTION" },
];

/**
 * 紧急联系人电话的掩码 —— **任何视角都是它**。
 *
 * 明文电话只有两个出口：本人查自己的紧急联系人、平台按用户查
 * （见 `EmergencyContactService`）。报名记录里连本人视角也只给掩码
 * （主规格 E2：「查询报名信息 → 紧急联系人电话以掩码形式返回」）。
 */
const EMERGENCY_CONTACT_PHONE_MASK = "******";

/**
 * 报名记录 → 响应体。
 *
 * ⚠️ **紧急联系人姓名默认「不带」**（`null`）—— 这是**安全默认值**（design.md D3）。
 * 报名记录是会被发起人与其他报名者看到的对象，所以紧急联系人**不能**挂在它上面；
 * 调用方必须**显式**声明「这是本人视角」才拿得到姓名。
 *
 * 0006a 接「按活动列报名人」时，直接复用本函数就拿不到紧急联系人 ——
 * 不改一行代码就不会泄漏。
 *
 * @param opts.emergencyContactName 本人视角的**明文**姓名；缺省即「不可见」。
 */
export function toEnrollment(
  row: EnrollmentRow,
  opts: { emergencyContactName?: string | null } = {},
): Enrollment {
  return {
    id: row.id,
    activityId: row.activityId,
    userId: row.userId,
    userNickname: row.user.nickname,
    status: row.status.toLowerCase() as Enrollment["status"],
    // 非本人视角为 null —— 看不到姓名，也就没有「谁填了谁」的信息
    emergencyContactName: opts.emergencyContactName ?? null,
    // 加密字段不回传明文
    emergencyContactPhone: EMERGENCY_CONTACT_PHONE_MASK,
    agreementAcceptedAt: row.agreementAcceptedAt.toISOString(),
    secretCode: row.secretCode
      ? {
          phrase: row.secretCode,
          kind: row.secretCodeKind?.toLowerCase() as
            "outfit" | "item" | "action",
        }
      : null,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class EnrollmentService {
  constructor(
    private readonly repository: EnrollmentRepository,
    private readonly emergencyContact: EmergencyContactService,
  ) {}

  async enroll(
    activityId: string,
    userId: string,
    dto: CreateEnrollmentDto,
  ): Promise<Enrollment> {
    // 1. 免责协议是硬门槛
    if (dto.agreementAccepted !== true) {
      throw new BadRequestException({
        code: "AGREEMENT_REQUIRED",
        message: "需先阅读并勾选《线下活动安全免责协议》",
      });
    }

    // 2. 重复报名
    const existing = await this.repository.findByActivityAndUser(
      activityId,
      userId,
    );
    if (existing && existing.status !== "CANCELLED") {
      throw new ConflictException({
        code: "ENROLLMENT_DUPLICATED",
        message: "你已报名过该活动",
      });
    }

    // 3. 暗号随机分配
    const secret =
      SECRET_CODE_POOL[Math.floor(Math.random() * SECRET_CODE_POOL.length)];

    // 4. **先加密再落库** —— 明文不进 repository 的参数（design.md D6）
    const contact = this.emergencyContact.encryptContact({
      name: dto.emergencyContactName,
      phone: dto.emergencyContactPhone,
    });

    // 5. 报名 + 占名额 + 写账号级紧急联系人（同事务，名额校验在里面）
    try {
      const { enrollment } = await this.repository.enrollWithQuota(
        activityId,
        userId,
        {
          emergencyContactName: contact.name,
          emergencyContactPhone: contact.phone,
          agreementAcceptedAt: new Date(),
          secretCode: secret.phrase,
          secretCodeKind: secret.kind,
        },
      );
      // 报名人是本人视角 ⇒ 姓名带出（电话仍是掩码）
      return toEnrollment(enrollment, {
        emergencyContactName: dto.emergencyContactName,
      });
    } catch (error) {
      if (error instanceof Error) {
        if (error.message === "ACTIVITY_NOT_FOUND") {
          throw new NotFoundException({
            code: "ACTIVITY_NOT_FOUND",
            message: "活动不存在或已下架",
          });
        }
        if (error.message === "ACTIVITY_FULL") {
          throw new ConflictException({
            code: "ACTIVITY_FULL",
            message: "活动名额已满",
          });
        }
      }
      throw error;
    }
  }

  async secretCode(
    enrollmentId: string,
    userId: string,
  ): Promise<{ phrase: string; kind: string }> {
    const row = await this.repository.findById(enrollmentId);
    if (!row) {
      throw new NotFoundException({
        code: "ENROLLMENT_NOT_FOUND",
        message: "报名记录不存在",
      });
    }
    if (row.userId !== userId) {
      throw new ForbiddenException({
        code: "ROLE_REQUIRED",
        message: "只能查看自己的入场暗号",
      });
    }
    if (!row.secretCode) {
      throw new NotFoundException({
        code: "ENROLLMENT_NOT_FOUND",
        message: "尚未生成入场暗号",
      });
    }
    return {
      phrase: row.secretCode,
      kind: row.secretCodeKind?.toLowerCase() ?? "outfit",
    };
  }

  /**
   * 我参与的活动 —— **本人视角**，所以紧急联系人姓名带出（电话仍是掩码）。
   *
   * 姓名是**报名当时的快照**（密文存在报名记录里），不是账号上「当前」那个 ——
   * 用户后来改了紧急联系人，历史报名记录不会跟着变（design.md D2）。
   */
  async listMine(userId: string): Promise<Enrollment[]> {
    const rows = await this.repository.listByUser(userId);
    return rows.map((row) =>
      toEnrollment(row, {
        emergencyContactName: this.emergencyContact.decryptContactName(
          row.emergencyContactName,
        ),
      }),
    );
  }
}
