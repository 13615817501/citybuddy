import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import type { AuthUser } from "../../common/decorators/current-user.decorator";
import { ActivityService } from "./activity.service";
import {
  ActivityDto,
  ActivityListDto,
  ActivityQueryDto,
  CancelActivityDto,
  CopywritingRequestDto,
  CopywritingResponseDto,
  CoverUploadUrlRequestDto,
  CoverUploadUrlResponseDto,
  CreateActivityDto,
  HostContactDto,
} from "./dto/activity.dto";
import { Roles } from "../../common/decorators/roles.decorator";
import { MEMBER_ROLES } from "../../common/constants/roles";

@ApiTags("activities")
@ApiBearerAuth()
@Roles(...MEMBER_ROLES)
@Controller("activities")
export class ActivityController {
  constructor(private readonly activityService: ActivityService) {}

  @Get()
  @ApiOperation({ summary: "活动广场列表" })
  @ApiOkResponse({ description: "活动列表", type: ActivityListDto })
  list(@Query() query: ActivityQueryDto) {
    return this.activityService.list(query);
  }

  /**
   * 我发起的活动列表 —— 从令牌取 userId，不含已取消。
   *
   * ⚠️ **独立端点，不复用 `GET /activities?hostId=xxx`** ——
   * 那个接口让客户端传 hostId，存在越权风险。
   */
  @Get("hosted-by-me")
  @ApiOperation({
    summary: "我发起的活动列表（不含已取消，按创建时间倒序）",
  })
  @ApiOkResponse({ description: "活动列表", type: ActivityListDto })
  hostedByMe(@CurrentUser() user: AuthUser) {
    return this.activityService.hostedByMe(user.id);
  }

  @Get(":id")
  @ApiOperation({ summary: "活动详情" })
  @ApiOkResponse({ description: "活动详情", type: ActivityDto })
  detail(@Param("id") id: string) {
    return this.activityService.detail(id);
  }

  /**
   * 该活动的团长联系方式 —— **只有该活动的未取消报名者能拿到**。
   *
   * ⚠️ **独立端点，不在活动详情里** —— 详情接口对所有登录用户开放，
   * 把手机号放进去就等于发给未报名者。
   */
  @Get(":id/host-contact")
  @ApiOperation({
    summary: "该活动的团长联系方式（仅该活动的报名者可见）",
    description:
      "未报名该活动返回 403 ACTIVITY_NOT_ENROLLED；" +
      "团长没填联系方式或联系方式无法解密时返回 phone=null（页面按「尚未提供」处理）。",
  })
  @ApiOkResponse({ description: "团长联系方式", type: HostContactDto })
  hostContact(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.activityService.hostContact(id, user.id);
  }

  @Post()
  @ApiOperation({ summary: "发起活动" })
  @ApiOkResponse({ description: "已创建的活动", type: ActivityDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateActivityDto) {
    return this.activityService.create(user.id, dto);
  }

  @Post("copywriting")
  @ApiOperation({
    summary: "AI 帮写文案",
    description:
      "根据已填信息生成标题、描述与标签；帮写失败时返回用户原本的输入（engine=fallback）",
  })
  @ApiOkResponse({
    description: "帮写结果",
    type: CopywritingResponseDto,
  })
  copywriting(
    @CurrentUser() _user: AuthUser,
    @Body() dto: CopywritingRequestDto,
  ) {
    return this.activityService.copywriting(dto);
  }

  @Post("cover-upload-url")
  @ApiOperation({
    summary: "获取封面图上传地址",
    description:
      "返回有时效的预签名 PUT 地址；客户端把文件直传对象存储，再把 coverKey 回传给发局接口",
  })
  @ApiOkResponse({
    description: "封面图上传地址",
    type: CoverUploadUrlResponseDto,
  })
  coverUploadUrl(
    @CurrentUser() user: AuthUser,
    @Body() dto: CoverUploadUrlRequestDto,
  ) {
    return this.activityService.createCoverUploadUrl(user.id, dto);
  }

  @Post(":id/cancel")
  @ApiOperation({ summary: "取消活动（仅发起人）" })
  @ApiOkResponse({ description: "已取消的活动", type: ActivityDto })
  cancel(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() dto: CancelActivityDto,
  ) {
    return this.activityService.cancel(id, user.id, dto);
  }
}
