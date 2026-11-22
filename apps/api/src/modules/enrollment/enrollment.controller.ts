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
} from "./dto/enrollment.dto";
import { EnrollmentService } from "./enrollment.service";

@ApiTags("enrollments")
@ApiBearerAuth()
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
  @ApiOkResponse({ description: "报名列表", type: [EnrollmentDto] })
  listMine(@CurrentUser() user: AuthUser) {
    return this.enrollmentService.listMine(user.id);
  }
}
