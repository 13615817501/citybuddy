import { Body, Controller, Get, Param, Put } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import {
  CurrentUser,
  type AuthUser,
} from "../../common/decorators/current-user.decorator";
import { ActivityFeedbackService } from "./activity-feedback.service";
import { ReviewDto, SubmitReviewDto } from "./dto/review.dto";
import { Roles } from "../../common/decorators/roles.decorator";
import { MEMBER_ROLES } from "../../common/constants/roles";

/**
 * 评价接口。
 *
 * ⚠️ **路由挂在 `/activities` 下，但控制器是独立的** ——
 * 评价属于 `activity-feedback` 能力域，不塞进 `activity` 模块；
 * 两处都用 `@Controller("activities")` 不冲突（路径段数与方法都不同）。
 */
@ApiTags("reviews")
@ApiBearerAuth()
@Roles(...MEMBER_ROLES)
@Controller("activities")
export class ActivityFeedbackController {
  constructor(private readonly feedback: ActivityFeedbackService) {}

  @Put(":activityId/reviews/:revieweeId")
  @ApiOperation({
    summary: "团长评价参加者（重复提交以最新一次覆盖）",
    description:
      "活动结束后可用。attended=true 时必须给 1–5 星；attended=false 表示标记未到场（不计入评价条数，但计入履约率）。",
  })
  @ApiOkResponse({ description: "评价记录", type: ReviewDto })
  submit(
    @CurrentUser() user: AuthUser,
    @Param("activityId") activityId: string,
    @Param("revieweeId") revieweeId: string,
    @Body() dto: SubmitReviewDto,
  ) {
    return this.feedback.submit(activityId, user.id, revieweeId, dto);
  }

  @Get(":activityId/reviews")
  @ApiOperation({ summary: "我作为团长给出的评价（某个活动）" })
  @ApiOkResponse({ description: "评价列表", type: [ReviewDto] })
  listGivenByHost(
    @CurrentUser() user: AuthUser,
    @Param("activityId") activityId: string,
  ) {
    return this.feedback.listGivenByHost(activityId, user.id);
  }
}
