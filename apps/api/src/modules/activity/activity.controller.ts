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
