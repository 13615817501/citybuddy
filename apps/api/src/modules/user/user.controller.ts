import { Controller, Get, Param } from "@nestjs/common";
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
  PublicProfileDto,
  ReviewListDto,
} from "./dto/user-profile.dto";
import { UserService } from "./user.service";

@ApiTags("users")
@ApiBearerAuth()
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

  @Get(":id")
  @ApiOperation({ summary: "他人档案（只有公开字段）" })
  @ApiOkResponse({ description: "公开档案", type: PublicProfileDto })
  profile(@Param("id") id: string) {
    return this.userService.profile(id);
  }
}
