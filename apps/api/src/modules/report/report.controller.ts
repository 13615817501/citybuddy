import { Body, Controller, Post } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import {
  CurrentUser,
  type AuthUser,
} from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { MEMBER_ROLES } from "../../common/constants/roles";
import { CreateReportDto } from "./dto/report.dto";
import { ReportService } from "./report.service";

/**
 * 用户提交举报。
 *
 * ⚠️ **只提供「提交」** —— 运营侧的处理在 `admin` 模块
 * （`GET /admin/reports`、`POST /admin/reports/:id/resolve`），
 * 那边有 `@Roles("operator", "admin")` 守卫。
 *
 * ⚠️ **举报人身份不外泄**：本控制器只有「提交」一个动作，
 * 没有「查询」—— 举报记录只能被运营看到。
 */
@ApiTags("reports")
@ApiBearerAuth()
@Roles(...MEMBER_ROLES)
@Controller("reports")
export class ReportController {
  constructor(private readonly reportService: ReportService) {}

  @Post()
  @ApiOperation({
    summary: "提交举报",
    description:
      "被举报对象可以是活动或用户；原因必填。" +
      "举报团长滥用联系方式时 targetType 传 user。",
  })
  @ApiCreatedResponse({ description: "举报已受理（待处理）" })
  submit(@CurrentUser() user: AuthUser, @Body() dto: CreateReportDto) {
    return this.reportService.submit(user.id, dto);
  }
}
