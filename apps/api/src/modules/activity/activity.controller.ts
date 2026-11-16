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
} from "./dto/activity.dto";

@ApiTags("activities")
@ApiBearerAuth()
@Controller("activities")
export class ActivityController {
  constructor(private readonly activityService: ActivityService) {}

  @Get()
  @ApiOperation({ summary: "活动广场列表" })
  @ApiOkResponse({ description: "活动列表", type: ActivityListDto })
  list(@Query() query: ActivityQueryDto) {
    return this.activityService.list(query);
  }

  @Get(":id")
  @ApiOperation({ summary: "活动详情" })
  @ApiOkResponse({ description: "活动详情", type: ActivityDto })
  detail(@Param("id") id: string) {
    return this.activityService.detail(id);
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
    @CurrentUser() _user: AuthUser,
    @Body() dto: CoverUploadUrlRequestDto,
  ) {
    return this.activityService.createCoverUploadUrl(dto);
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
