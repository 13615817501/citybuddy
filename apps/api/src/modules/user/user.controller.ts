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
import {
  CreditRecordListDto,
  MeProfileDto,
  PendingReviewActivityListDto,
  PreferencesDto,
  PublicProfileDto,
  ReviewListDto,
  UpdatePreferencesDto,
} from "./dto/user-profile.dto";
import { UserService } from "./user.service";
import { Roles } from "../../common/decorators/roles.decorator";
import { MEMBER_ROLES } from "../../common/constants/roles";

@ApiTags("users")
@ApiBearerAuth()
@Roles(...MEMBER_ROLES)
@Controller("users")
export class UserController {
  constructor(private readonly userService: UserService) {}

  /**
   * 我的资料 —— **必须声明在 `:id` 之前**：
   * 两条路由都是两段，字面量 `me` 靠声明顺序先匹配
   * （与 `enrollments` 模块里 `activities/:id` 的那条规则一样）。
   */
  @Get("me")
  @ApiOperation({
    summary: "个人中心：资料 + 有效信用分 + 评价与履约概况",
  })
  @ApiOkResponse({ description: "个人中心数据", type: MeProfileDto })
  me(@CurrentUser() user: AuthUser) {
    return this.userService.me(user.id);
  }

  @Get("me/ratings")
  @ApiOperation({ summary: "我收到的评价（含短评）" })
  @ApiOkResponse({ description: "评价列表", type: ReviewListDto })
  myRatings(@CurrentUser() user: AuthUser) {
    return this.userService.myRatings(user.id);
  }

  @Get("me/credit-records")
  @ApiOperation({ summary: "我的信用分变动历史（倒序）" })
  @ApiOkResponse({ description: "变动记录", type: CreditRecordListDto })
  myCreditRecords(@CurrentUser() user: AuthUser) {
    return this.userService.myCreditRecords(user.id);
  }

  @Get("me/pending-reviews")
  @ApiOperation({
    summary: "待评价活动列表（我作为团长、已结束、尚未评价全部参加者）",
  })
  @ApiOkResponse({
    description: "待评价活动列表",
    type: PendingReviewActivityListDto,
  })
  pendingReviews(@CurrentUser() user: AuthUser) {
    return this.userService.pendingReviews(user.id);
  }

  /**
   * 更新「我的偏好标签与常住区域」。
   *
   * **userId 从令牌取** —— 请求体里没有 userId，所以这个接口**改不了别人的**。
   *
   * ⚠️ **声明在 `:id` 之前**：路径都是两段，方法不同（PUT vs GET）本来不会撞；
   * 仍然放在前面是为了让「me」这类字面量段先于参数段匹配
   * （与 `enrollments` 模块里 `activities/:id` 的那条规则一样）。
   */
  @Put("me/preferences")
  @ApiOperation({
    summary: "更新我的偏好标签与常住区域（仅本人可写）",
    description:
      "没提交的字段保持原值；preferenceTags 传空数组表示清空偏好。" +
      "偏好标签取值非法返回 422 PREFERENCE_TAG_INVALID，区域编码无法识别返回 422 VALIDATION_ERROR。",
  })
  @ApiOkResponse({
    description: "保存后的偏好与常住区域",
    type: PreferencesDto,
  })
  updatePreferences(
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdatePreferencesDto,
  ) {
    return this.userService.updatePreferences(user.id, dto);
  }

  @Get(":id")
  @ApiOperation({ summary: "他人档案（只有公开字段）" })
  @ApiOkResponse({ description: "公开档案", type: PublicProfileDto })
  profile(@Param("id") id: string) {
    return this.userService.profile(id);
  }
}
