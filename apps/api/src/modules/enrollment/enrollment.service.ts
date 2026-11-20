import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import type { ActivityParticipant, Enrollment } from "@citybuddy/shared";
import { EmergencyContactService } from "../emergency-contact/emergency-contact.service";
import {
  EnrollmentRepository,
  type EnrollmentParticipantRow,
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
    // 1. 免责协议是硬门槛（422 —— 与错误码表一致）
    if (dto.agreementAccepted !== true) {
      throw new UnprocessableEntityException({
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

    // 3. 紧急联系人：本次填了就用本次的，没填就复用账号上已保存的
    //    （主规格 E2「供后续报名复用」；见 design.md D4）
    const contact = await this.resolveEmergencyContact(userId, dto);

    // 4. 暗号随机分配
    const secret =
      SECRET_CODE_POOL[Math.floor(Math.random() * SECRET_CODE_POOL.length)];

    // 5. **先加密再落库** —— 明文不进 repository 的参数（design.md D6）
    const encrypted = this.emergencyContact.encryptContact(contact);

    // 6. 报名 + 占名额 + 写账号级紧急联系人（同事务，资格判定与占名额在里面）
    try {
      const { enrollment } = await this.repository.enrollWithQuota(
        activityId,
        userId,
        {
          emergencyContactName: encrypted.name,
          emergencyContactPhone: encrypted.phone,
          agreementAcceptedAt: new Date(),
          secretCode: secret.phrase,
          secretCodeKind: secret.kind,
        },
      );
      // 报名人是本人视角 ⇒ 姓名带出（电话仍是掩码）
      return toEnrollment(enrollment, {
        emergencyContactName: contact.name,
      });
    } catch (error) {
      throw this.toHttpError(error);
    }
  }

  /**
   * 紧急联系人的取值 —— 三种情形（design.md D4）。
   *
   * | 请求里带了什么   | 行为                                                       |
   * | ---------------- | ---------------------------------------------------------- |
   * | 两个都带         | 用本次填的，并**以本次为准**更新账号上已保存的             |
   * | 两个都不带       | **复用**账号上已保存的；一个都没存过 → 拒绝并指明缺失项   |
   * | **只带一个**     | **拒绝**并指明缺的是哪一个                                 |
   *
   * ⚠️ **只带一个为什么不拼**：拼出来的是「新名字 + 旧电话」这种半新半旧的
   * 紧急联系人 —— 真出事时打过去的是旧号码，界面上显示的却是新名字。
   * **宁可让用户重填两个字段，也不要给一个说不清来源的联系人。**
   */
  private async resolveEmergencyContact(
    userId: string,
    dto: CreateEnrollmentDto,
  ): Promise<{ name: string; phone: string }> {
    const name = dto.emergencyContactName;
    const phone = dto.emergencyContactPhone;

    // 两个都没带 → 复用账号上已保存的
    if (!name && !phone) {
      const saved = await this.emergencyContact.saved(userId);
      if (!saved) {
        throw new UnprocessableEntityException({
          code: "EMERGENCY_CONTACT_REQUIRED",
          message: "请填写紧急联系人姓名与电话",
          details: {
            missing: ["emergencyContactName", "emergencyContactPhone"],
          },
        });
      }
      return saved;
    }

    // 只带一个 → 拒绝，不拼
    if (!name || !phone) {
      const missing = !name
        ? ["emergencyContactName"]
        : ["emergencyContactPhone"];
      throw new UnprocessableEntityException({
        code: "EMERGENCY_CONTACT_REQUIRED",
        message: !name ? "请补充紧急联系人姓名" : "请补充紧急联系人电话",
        details: { missing },
      });
    }

    return { name, phone };
  }

  /**
   * 数据层的哨兵错误 → HTTP 异常（design.md D9 的错误码表）。
   *
   * **不认识的错误原样抛出** —— 静默兜底成 500 会把真因藏起来。
   */
  private toHttpError(error: unknown): unknown {
    if (!(error instanceof Error)) {
      return error;
    }
    switch (error.message) {
      case "ACTIVITY_NOT_FOUND":
        return new NotFoundException({
          code: "ACTIVITY_NOT_FOUND",
          message: "活动不存在或已下架",
        });
      case "ACTIVITY_CANCELLED":
        return new ConflictException({
          code: "ACTIVITY_CANCELLED",
          message: "活动已取消",
        });
      case "ACTIVITY_OFFLINE":
        return new ConflictException({
          code: "ACTIVITY_OFFLINE",
          message: "活动已被强制下架",
        });
      case "ENROLLMENT_CLOSED":
        return new UnprocessableEntityException({
          code: "ENROLLMENT_CLOSED",
          message: "报名已截止",
        });
      case "ACTIVITY_FULL":
        return new ConflictException({
          code: "ACTIVITY_FULL",
          message: "活动名额已满",
        });
      case "ENROLLMENT_DUPLICATED":
        return new ConflictException({
          code: "ENROLLMENT_DUPLICATED",
          message: "你已报名过该活动",
        });
      default:
        return error;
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

  /**
   * 按活动列报名人 —— 活动详情页的「已报名搭子头像」。
   *
   * **活动不存在 → 404**：名单为空与活动不存在是两回事（design.md D5）。
   */
  async listByActivity(activityId: string): Promise<ActivityParticipant[]> {
    const exists = await this.repository.activityExists(activityId);
    if (!exists) {
      throw new NotFoundException({
        code: "ACTIVITY_NOT_FOUND",
        message: "活动不存在",
      });
    }
    const rows = await this.repository.listByActivity(activityId);
    return rows.map(toActivityParticipant);
  }
}

/**
 * 报名记录 → **名单项**。
 *
 * ⚠️ **走一遍 `toEnrollment(row)` 的默认参数**（design.md D5）：
 * 不传 opts 就拿不到紧急联系人姓名（恒为 `null`）、电话恒为掩码 ——
 * 这是 0004b 留的**安全默认值**，名单接口靠「不传」继承它，
 * 而不是靠「每个调用方都记得脱敏」。
 *
 * ⚠️ **暗号不取**：`toEnrollment` 会把 `row.secretCode` 原样带出来，
 * 而暗号是**本人可见**的（`GET /enrollments/{id}/secret-code` 有 403 守卫）——
 * 名单里带出去等于绕过那道守卫，把每个人的暗号公开。
 *
 * 名单**结构上**就不含联系方式类字段（spec：「名单 SHALL NOT 包含…」）。
 */
export function toActivityParticipant(
  row: EnrollmentParticipantRow,
): ActivityParticipant {
  const enrollment = toEnrollment(row);
  return {
    userId: enrollment.userId,
    userNickname: enrollment.userNickname,
    userAvatarUrl: row.user.avatarUrl,
    // 信用分与偏好细分标签 —— 名单里显示成「信用94 · 新手友好」那一类
    creditScore: row.user.creditScore,
    preferenceSubTags: row.user.preferenceSubTags,
    status: enrollment.status,
    createdAt: enrollment.createdAt,
  };
}
