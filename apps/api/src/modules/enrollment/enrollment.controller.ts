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
  CreateEnrollmentDto,
  EnrollmentDto,
  SecretCodeDto,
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

  @Get("mine")
  @ApiOperation({ summary: "我参与的活动" })
  @ApiOkResponse({ description: "报名列表", type: [EnrollmentDto] })
  listMine(@CurrentUser() user: AuthUser) {
    return this.enrollmentService.listMine(user.id);
  }

  @Get(":id/secret-code")
  @ApiOperation({ summary: "查看入场暗号" })
  @ApiOkResponse({ description: "入场暗号", type: SecretCodeDto })
  secretCode(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.enrollmentService.secretCode(id, user.id);
  }
}
