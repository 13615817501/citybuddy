import { Body, Controller, Post } from "@nestjs/common";
import {
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { Public } from "../../common/decorators/public.decorator";
import { ErrorDto } from "../../common/dto/error.dto";
import {
  AuthService,
  type AdminLoginResult,
  type AuthTokens,
  type WechatLoginResult,
} from "./auth.service";
import {
  AdminLoginDto,
  AdminLoginResponseDto,
  AuthTokensDto,
  LoginBySmsDto,
  WechatLoginDto,
  WechatLoginResponseDto,
} from "./dto/auth.dto";

@ApiTags("auth")
@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post("login/sms")
  @ApiOperation({ summary: "手机号验证码登录" })
  @ApiOkResponse({ description: "令牌对", type: AuthTokensDto })
  @ApiUnauthorizedResponse({ description: "验证码错误", type: ErrorDto })
  loginBySms(@Body() dto: LoginBySmsDto): Promise<AuthTokens> {
    return this.authService.loginWithSms(dto.phone, dto.code);
  }

  @Public()
  @Post("login/wechat")
  @ApiOperation({
    summary: "微信授权登录（首次授权自动建号，建号时写入偏好标签与常住区域）",
  })
  @ApiOkResponse({
    description: "令牌对与用户资料",
    type: WechatLoginResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: "微信授权凭证无效或已过期",
    type: ErrorDto,
  })
  loginByWechat(@Body() dto: WechatLoginDto): Promise<WechatLoginResult> {
    return this.authService.loginWithWechat(dto);
  }

  /**
   * B 端运营登录 —— **独立于 C 端的登录入口**（`account-and-identity` 的 A2）。
   *
   * ⚠️ **绝不建号**：C 端登录对陌生手机号会建号，B 端不会 ——
   * 否则「知道一个账号 + 一个密码」就等于「能进后台」。
   * ⚠️ **非运营角色在这里就被拒**（403），不是进了后台才报错。
   */
  @Public()
  @Post("login/admin")
  @ApiOperation({
    summary: "B 端运营登录（账号 + 密码；账号须具备运营角色，且不自动建号）",
  })
  @ApiOkResponse({
    description: "令牌对与账号角色",
    type: AdminLoginResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: "账号或密码不正确",
    type: ErrorDto,
  })
  loginByAdmin(@Body() dto: AdminLoginDto): Promise<AdminLoginResult> {
    return this.authService.loginWithAdmin(dto.account, dto.password);
  }
}
