import { Body, Controller, Get, Param, Post } from "@nestjs/common";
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
