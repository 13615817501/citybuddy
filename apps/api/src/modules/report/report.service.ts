import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import type { Report } from "@citybuddy/shared";
import { CreateReportDto, ReportTargetTypeDto } from "./dto/report.dto";
import { ReportRepository } from "./report.repository";

/**
 * 举报的受理。
 *
 * ⚠️ **这一层只管「受理」** —— 运营侧的处理（列举报、标记已处理、封禁用户）
 * 在 `admin` 模块，那边已有 `GET /admin/reports` 与 `POST /admin/reports/:id/resolve`。
 * 本轮补的是**用户提交**那一环 —— 此前**没有任何端点**能创建举报，
 * 所以 `reports` 表实测**一行都没有**。
 */
@Injectable()
export class ReportService {
  constructor(private readonly repository: ReportRepository) {}

  /**
   * 提交一条举报。
   *
   * ⚠️ **对象必须存在** —— 不存在就拒绝，不留下一条指向空气的举报
   * （风控台账里指向空对象的记录，运营看不懂）。
   */
  async submit(reporterId: string, dto: CreateReportDto): Promise<Report> {
    const reason = dto.reason.trim();
    if (!reason) {
      throw new UnprocessableEntityException({
        code: "VALIDATION_ERROR",
        message: "请填写举报原因",
      });
    }

    const isActivity = dto.targetType === ReportTargetTypeDto.ACTIVITY;
    const exists = isActivity
      ? await this.repository.activityExists(dto.targetId)
      : await this.repository.userExists(dto.targetId);
    if (!exists) {
      throw new NotFoundException({
        code: isActivity ? "ACTIVITY_NOT_FOUND" : "USER_NOT_FOUND",
        message: "被举报对象不存在",
      });
    }

    const row = await this.repository.create({
      reporterId,
      targetType: isActivity ? "ACTIVITY" : "USER",
      targetId: dto.targetId,
      // ⚠️ 按类型写对应的那一列（见 report.repository.ts 的说明）
      targetActivityId: isActivity ? dto.targetId : null,
      targetUserId: isActivity ? null : dto.targetId,
      reason,
    });

    return {
      id: row.id,
      reporterId: row.reporterId,
      targetType: row.targetType === "ACTIVITY" ? "activity" : "user",
      targetId: row.targetId,
      reason: row.reason,
      status: row.status.toLowerCase() as Report["status"],
      createdAt: row.createdAt.toISOString(),
    };
  }
}
