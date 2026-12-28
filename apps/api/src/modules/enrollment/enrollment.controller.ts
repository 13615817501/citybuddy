import { Body, Controller, Delete, Get, Param, Post } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import type { AuthUser } from "../../common/decorators/current-user.decorator";
import {
  ActivityParticipantDto,
  CreateEnrollmentDto,
  EnrollmentDto,
  EnrollmentExportDto,
  MyEnrollmentDto,
} from "./dto/enrollment.dto";
import { EnrollmentService } from "./enrollment.service";
import { Roles } from "../../common/decorators/roles.decorator";
import { MEMBER_ROLES } from "../../common/constants/roles";

@ApiTags("enrollments")
@ApiBearerAuth()
@Roles(...MEMBER_ROLES)
@Controller("enrollments")
export class EnrollmentController {
  constructor(private readonly enrollmentService: EnrollmentService) {}

  @Post("activities/:activityId")
  @ApiOperation({ summary: "报名活动（含免责协议与紧急联系人）" })
  @ApiOkResponse({ description: "报名记录", type: EnrollmentDto })
  enroll(
    @CurrentUser() user: AuthUser,
    @Param("activityId") activityId: string,
    @Body() dto: CreateEnrollmentDto,
  ) {
    return this.enrollmentService.enroll(activityId, user.id, dto);
  }

  /**
   * 取消报名 —— **本人**取消自己对该活动的报名（0020）。
   *
   * ⚠️ **与报名 `POST` 同路径不同方法**（design.md D1）：
   * 取消的对象是「某用户对某活动的一次报名」，自然键就是 `(activityId, userId)`，
   * 而报名记录本来就保留（状态置 `cancelled`，不是删行）⇒
   * `DELETE` 在这里是「取消生效」的惯用表达。
   *
   * ⚠️ **活动开始后（含恰好开始时刻）不可取消** → 422 `ENROLLMENT_CANCEL_CLOSED`；
   * 重复取消是幂等的 → 409 `ENROLLMENT_CANCELLED`（**不重复释放名额**）。
   */
  @Delete("activities/:activityId")
  @ApiOperation({
    summary: "取消报名（本人，活动开始前）",
    description:
      "取消本人在该活动上的报名并释放名额（同一事务内原子完成）。" +
      "活动开始后（含恰好开始时刻）不可取消 —— 422 ENROLLMENT_CANCEL_CLOSED；" +
      "重复取消幂等 —— 409 ENROLLMENT_CANCELLED；未报名 —— 404 ENROLLMENT_NOT_FOUND。",
  })
  @ApiOkResponse({ description: "已取消的报名记录", type: EnrollmentDto })
  cancel(
    @CurrentUser() user: AuthUser,
    @Param("activityId") activityId: string,
  ) {
    return this.enrollmentService.cancel(activityId, user.id);
  }

  /**
   * 按活动列报名人 —— 与报名**同路径不同方法**。
   *
   * 名单**不含**紧急联系人（见 `ActivityParticipantDto`）。
   */
  @Get("activities/:activityId")
  @ApiOperation({ summary: "按活动列报名人（不含紧急联系人）" })
  @ApiOkResponse({ description: "报名人列表", type: [ActivityParticipantDto] })
  listByActivity(@Param("activityId") activityId: string) {
    return this.enrollmentService.listByActivity(activityId);
  }

  @Get("mine")
  @ApiOperation({ summary: "我参与的活动" })
  @ApiOkResponse({ description: "报名列表", type: [MyEnrollmentDto] })
  listMine(@CurrentUser() user: AuthUser) {
    return this.enrollmentService.listMine(user.id);
  }

  /**
   * 导出报名表 —— 仅活动发起人可用，活动未结束时拒绝。
   *
   * ⚠️ **CSV 内容不含紧急联系人**：安全红线，仓库层物理排除。
   */
  @Get("activities/:activityId/export")
  @ApiOperation({
    summary: "导出报名表 CSV（仅发起人、活动结束后）",
    description:
      "返回预签名下载链接（15 分钟时效）。" +
      "H5 用 window.location.href 下载；小程序用 wx.downloadFile + wx.openDocument。" +
      "非发起人返回 403 ACTIVITY_NOT_HOST；活动未结束返回 409 ACTIVITY_NOT_ENDED。",
  })
  @ApiOkResponse({ description: "CSV 下载链接", type: EnrollmentExportDto })
  exportEnrollments(
    @CurrentUser() user: AuthUser,
    @Param("activityId") activityId: string,
  ) {
    return this.enrollmentService.exportEnrollments(activityId, user.id);
  }
}
