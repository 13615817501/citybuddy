import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { Roles } from "../../common/decorators/roles.decorator";
import { EmergencyContactDto } from "../emergency-contact/dto/emergency-contact.dto";
import { AdminService } from "./admin.service";

@ApiTags("admin")
@ApiBearerAuth()
@Roles("operator", "admin")
@Controller("admin")
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get("dashboard")
  @ApiOperation({ summary: "数据看板：日活、发布量、AI 匹配成功率与降级率" })
  dashboard() {
    return this.adminService.dashboard();
  }

  @Get("activities")
  @ApiOperation({ summary: "活动审核列表" })
  listActivities(@Query("status") status?: string) {
    return this.adminService.listActivities(status);
  }

  @Post("activities/:id/offline")
  @ApiOperation({ summary: "强制下架违规活动" })
  offlineActivity(@Param("id") id: string, @Body() body: { reason?: string }) {
    return this.adminService.offlineActivity(id, body?.reason);
  }

  @Get("users")
  @ApiOperation({ summary: "用户管理列表" })
  listUsers(@Query("keyword") keyword?: string) {
    return this.adminService.listUsers(keyword);
  }

  @Post("users/:id/ban")
  @ApiOperation({ summary: "封禁用户" })
  banUser(@Param("id") id: string, @Body() body: { until?: string }) {
    return this.adminService.banUser(
      id,
      body?.until ? new Date(body.until) : undefined,
    );
  }

  @Post("users/:id/credit-score")
  @ApiOperation({ summary: "调整信用分" })
  adjustCreditScore(
    @Param("id") id: string,
    @Body() body: { delta: number; reason: string },
  ) {
    return this.adminService.adjustCreditScore(id, body.delta, body.reason);
  }

  @Get("users/:userId/emergency-contact")
  @ApiOperation({
    summary: "按用户查询紧急联系人（平台可见；仅本人与平台可查）",
  })
  @ApiOkResponse({ description: "紧急联系人", type: EmergencyContactDto })
  emergencyContact(@Param("userId") userId: string) {
    return this.adminService.emergencyContact(userId);
  }

  @Get("reports")
  @ApiOperation({ summary: "举报列表" })
  listReports(@Query("status") status?: string) {
    return this.adminService.listReports(status);
  }

  @Post("reports/:id/resolve")
  @ApiOperation({ summary: "处理举报" })
  resolveReport(
    @Param("id") id: string,
    @Body() body: { resolution?: string },
  ) {
    return this.adminService.resolveReport(id, body?.resolution);
  }

  @Get("sensitive-words")
  @ApiOperation({ summary: "敏感词库" })
  listSensitiveWords() {
    return this.adminService.listSensitiveWords();
  }

  @Post("sensitive-words")
  @ApiOperation({ summary: "新增敏感词" })
  addSensitiveWord(@Body() body: { word: string; category: string }) {
    return this.adminService.addSensitiveWord(body.word, body.category);
  }

  @Get("ai-debug")
  @ApiOperation({ summary: "AI 调试台：查询意图提取与三路召回打分" })
  aiDebug(@Query("query") query = "") {
    return this.adminService.aiDebug(query);
  }
}
