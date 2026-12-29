import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import type {
  ActivityParticipant,
  Enrollment,
  MyEnrollment,
} from "@citybuddy/shared";
import { EmergencyContactService } from "../emergency-contact/emergency-contact.service";
import { StorageService } from "../storage/storage.service";
import {
  EnrollmentRepository,
  type EnrollmentParticipantRow,
  type EnrollmentRow,
  type MyEnrollmentRow,
} from "./enrollment.repository";
import type { CreateEnrollmentDto } from "./dto/enrollment.dto";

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
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * 「我参与的活动」列表项的映射 —— **在 `toEnrollment` 之上多带两列**。
 *
 * ⚠️ **活动被删时两列都是 `null`**（不是空字符串）⇒
 * 「拿不到标题」与「标题是空的」**分得开** ⇒
 * 前端据此显示占位「该活动已下架或不存在」，**不编造、不用 id 前 8 位**。
 */
export function toMyEnrollment(
  row: MyEnrollmentRow,
  opts: { emergencyContactName?: string | null } = {},
): MyEnrollment {
  return {
    ...toEnrollment(row, opts),
    activityTitle: row.activity?.title ?? null,
    activityStartsAt: row.activity
      ? row.activity.scheduledAt.toISOString()
      : null,
  };
}

@Injectable()
export class EnrollmentService {
  constructor(
    private readonly repository: EnrollmentRepository,
    private readonly emergencyContact: EmergencyContactService,
    private readonly storage: StorageService,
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

    // 3. **发起人不能报名自己的活动**（2026-12-22 修）
    //
    // ⚠️ **为什么这是硬规则**：团长自己占掉一个名额，
    // 报名人数里就有一个是「不是来参加的人」—— 报名表、履约统计、
    // 「还差几人成行」全都被污染了，而团长**永远不该出现在自己的名单里**。
    //
    // ⚠️ **放在「重复报名」之后、「紧急联系人」之前** ——
    // 这样**活动不存在**时仍然由后面的事务抛 404（错误码顺序不变）。
    const activity = await this.repository.findActivityHostAndEnds(activityId);
    if (activity && activity.hostId === userId) {
      throw new ConflictException({
        code: "HOST_CANNOT_ENROLL_SELF",
        message: "你是这个活动的发起人，不能报名自己的活动",
      });
    }

    // 4. 紧急联系人：本次填了就用本次的，没填就复用账号上已保存的
    //    （主规格 E2「供后续报名复用」；见 design.md D4）
    const contact = await this.resolveEmergencyContact(userId, dto);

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
   * 取消报名 —— **本人**对自己在某活动上的报名（0020）。
   *
   * ⚠️ **判定全在仓库层的事务里**：时间边界（活动开始前）、名额释放、
   * 并发幂等都由 `cancelWithQuotaRelease` 的护栏语句负责，
   * 这里**只负责把仓库抛出的原因码翻译成 HTTP 错误**。
   *
   * ⚠️ **返回报名记录（状态已是 `cancelled`）** —— 响应体复用 `EnrollmentDto`，
   * 契约**不加字段**（`EnrollmentStatus` 早已含 `cancelled`）。
   */
  async cancel(activityId: string, userId: string): Promise<Enrollment> {
    try {
      const enrollment = await this.repository.cancelWithQuotaRelease(
        activityId,
        userId,
      );
      // 本人视角 ⇒ 紧急联系人姓名带出（电话仍是掩码）
      return toEnrollment(enrollment, {
        emergencyContactName: this.emergencyContact.decryptContactName(
          enrollment.emergencyContactName,
        ),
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
      // ---- 取消报名（0020）----
      case "ENROLLMENT_NOT_FOUND":
        return new NotFoundException({
          code: "ENROLLMENT_NOT_FOUND",
          message: "你未报名该活动",
        });
      case "ENROLLMENT_CANCELLED":
        // 幂等：已取消过就还是「已取消」，**不重复释放名额**
        return new ConflictException({
          code: "ENROLLMENT_CANCELLED",
          message: "报名已取消",
        });
      case "ENROLLMENT_CANCEL_CLOSED":
        // 与报名截止 `ENROLLMENT_CLOSED` 同族：同一个时刻（活动开始时刻），
        // 拒绝的是**取消**而不是报名 —— 422
        return new UnprocessableEntityException({
          code: "ENROLLMENT_CANCEL_CLOSED",
          message: "活动已开始，不能取消报名",
        });
      case "ENROLLMENT_CANCEL_CONFLICT":
        return new ConflictException({
          code: "ENROLLMENT_CANCEL_CONFLICT",
          message: "取消失败，请稍后重试",
        });
      default:
        return error;
    }
  }

  /**
   * 我参与的活动 —— **本人视角**，所以紧急联系人姓名带出（电话仍是掩码）。
   *
   * 姓名是**报名当时的快照**（密文存在报名记录里），不是账号上「当前」那个 ——
   * 用户后来改了紧急联系人，历史报名记录不会跟着变（design.md D2）。
   */
  /**
   * 「我参与的活动」列表 —— **带活动标题与开始时间**。
   *
   * ⚠️ **只有这个端点带活动信息** —— 报名创建/详情响应**不带**
   * （Owner 2026-12-22 拍板：拆 `MyEnrollmentDto`，不复用 `EnrollmentDto`）。
   *
   * ⚠️ **一次查询拿全**（读模型里 join 活动表）—— 不逐条取详情（N+1）。
   */
  async listMine(userId: string): Promise<MyEnrollment[]> {
    const rows = await this.repository.listByUser(userId);
    return rows.map((row) =>
      toMyEnrollment(row, {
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

  /**
   * 导出报名表 —— 生成 CSV 并上传 S3，返回下载链接。
   *
   * ⚠️ **安全红线**：CSV 只含昵称 / 报名时间 / 报名状态，物理排除紧急联系人。
   * 仓库层的 `listForExport` 显式 SELECT 字段，结构上就不含敏感字段。
   */
  async exportEnrollments(
    activityId: string,
    userId: string,
  ): Promise<{ url: string; expiresIn: number }> {
    // 权限校验：必须是活动发起人
    const activity = await this.repository.findActivityHostAndEnds(activityId);
    if (!activity) {
      throw new NotFoundException({
        code: "ACTIVITY_NOT_FOUND",
        message: "活动不存在",
      });
    }
    if (activity.hostId !== userId) {
      throw new ForbiddenException({
        code: "ACTIVITY_NOT_HOST",
        message: "只有活动发起人可以导出报名表",
      });
    }
    // 活动未结束时不可导出
    if (activity.endsAt > new Date()) {
      throw new ConflictException({
        code: "ACTIVITY_NOT_ENDED",
        message: "活动结束后才能导出报名表",
      });
    }

    // 显式 SELECT 字段，物理排除紧急联系人
    const rows = await this.repository.listForExport(activityId);

    // 生成 CSV（UTF-8 with BOM，Excel 友好）
    const BOM = "﻿";
    const header = "昵称,报名时间,报名状态\n";
    const csvRows = rows
      .map((row) => {
        const nickname = escapeCsvField(row.user.nickname);
        const createdAt = row.createdAt.toISOString();
        const status = row.status.toLowerCase();
        return `${nickname},${createdAt},${status}`;
      })
      .join("\n");
    const csvContent = BOM + header + csvRows;
    const buffer = Buffer.from(csvContent, "utf-8");

    // 上传 S3
    const key = this.storage.buildExportKey();
    const { publicUrl } = await this.storage.uploadBuffer(
      buffer,
      key,
      "text/csv; charset=utf-8",
    );

    // 有效期 15 分钟（与封面图上传 URL 同口径）
    const expiresIn = 900;

    return { url: publicUrl, expiresIn };
  }
}

/**
 * CSV 字段转义 —— 含逗号、引号或换行时用双引号包裹，内部双引号翻倍。
 */
function escapeCsvField(value: string): string {
  if (/[,"\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * 报名记录 → **名单项**。
 *
 * ⚠️ **走一遍 `toEnrollment(row)` 的默认参数**（design.md D5）：
 * 不传 opts 就拿不到紧急联系人姓名（恒为 `null`）、电话恒为掩码 ——
 * 这是 0004b 留的**安全默认值**，名单接口靠「不传」继承它，
 * 而不是靠「每个调用方都记得脱敏」。
 *
 * ⚠️ **报名记录里没有任何「相认类」字段**：旧的入场暗号由平台随机分配、
 * 只有本人可见，团长手里一份都没有 —— 它从来没起过「线下相认」的作用，
 * 已随 `0006b` 整套删除。现在报名记录里只剩紧急联系人（本人视角可见姓名、
 * 任何视角都是掩码）。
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
