import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsPhoneNumber,
  IsString,
  IsUrl,
  Length,
  Matches,
  MaxLength,
} from "class-validator";
import { PREFERENCE_TAGS } from "../../../common/constants/preference-tags";
import { PREFERENCE_SUB_TAGS } from "../../../common/constants/preference-sub-tags";
import { USER_ROLES } from "../../../common/constants/roles";
import { UserProfileDto } from "./user.dto";

/** 手机号验证码登录请求。 */
export class LoginBySmsDto {
  @ApiProperty({ description: "手机号", example: "13800138000" })
  @IsPhoneNumber("CN")
  phone!: string;

  @ApiProperty({ description: "短信验证码", example: "123456" })
  @IsString()
  @Length(6, 6)
  code!: string;
}

/** 微信授权登录请求。 */
export class WechatLoginDto {
  @ApiProperty({
    description: "小程序 wx.login 拿到的临时凭证",
    maxLength: 256,
    example: "0a3xYz1aBcDeFgHiJkLmNoPqRsTuVwX",
  })
  @IsString()
  @Length(1, 256)
  code!: string;

  @ApiPropertyOptional({
    description: "用户昵称（微信不返回昵称，必须由用户自己填）",
    maxLength: 50,
    example: "阿搭",
  })
  @IsOptional()
  @IsString()
  @Length(1, 50)
  nickname?: string;

  @ApiPropertyOptional({
    description: "头像地址",
    maxLength: 500,
    example: "https://cdn.example.com/avatar/a.png",
  })
  @IsOptional()
  @IsUrl()
  @MaxLength(500)
  avatarUrl?: string;

  @ApiPropertyOptional({
    description: "手机号（选填；加密存储，同一手机号只对应一个账号）",
    example: "13800138000",
  })
  @IsOptional()
  @IsPhoneNumber("CN")
  phone?: string;

  @ApiPropertyOptional({
    description:
      "偏好标签（活动类别）。取值是共享契约里的 PreferenceTag —— 设计稿的细分标签由前端映射后提交",
    type: [String],
    enum: [...PREFERENCE_TAGS],
    example: ["sports", "food"],
  })
  @IsOptional()
  @IsArray()
  @IsEnum(PREFERENCE_TAGS, { each: true })
  @ArrayMaxSize(PREFERENCE_TAGS.length)
  preferenceTags?: string[];

  @ApiPropertyOptional({
    description:
      "偏好**细分标签**（用户真正勾的那几个）—— 回显用。**给了它就以它为准**（类目由服务端推导）；不给才用 preferenceTags",
    type: [String],
    example: ["羽毛球搭子", "剧本杀/重策桌游"],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(PREFERENCE_SUB_TAGS.length)
  preferenceSubTags?: string[];

  @ApiPropertyOptional({
    description: "常住城市（行政区划代码，GB/T 2260）",
    example: "310000",
  })
  @IsOptional()
  @IsString()
  @Matches(/^\d{6}$/, { message: "常住城市必须是 6 位行政区划代码" })
  homeCityCode?: string;

  @ApiPropertyOptional({
    description: "常住区域（行政区划代码，GB/T 2260）",
    example: "310115",
  })
  @IsOptional()
  @IsString()
  @Matches(/^\d{6}$/, { message: "常住区域必须是 6 位行政区划代码" })
  homeDistrictCode?: string;
}

/** 令牌对。 */
export class AuthTokensDto {
  @ApiProperty({ description: "访问令牌（放在 Authorization 头里）" })
  accessToken!: string;

  @ApiProperty({ description: "刷新令牌" })
  refreshToken!: string;

  @ApiProperty({ description: "访问令牌有效期（秒）", example: 900 })
  expiresIn!: number;
}

/** 微信授权登录响应 —— 令牌 + 用户资料。 */
export class WechatLoginResponseDto extends AuthTokensDto {
  @ApiProperty({ description: "用户资料", type: UserProfileDto })
  user!: UserProfileDto;
}

/**
 * B 端运营登录请求 —— **账号 + 密码**。
 *
 * ⚠️ **与 C 端登录是两条独立的入口**：
 * - C 端 `LoginBySmsDto`（手机号 + 验证码）对陌生手机号**建号**；
 * - B 端**绝不建号**（见 `AuthService.loginWithAdmin`）——
 *   否则「知道一个账号 + 一个密码」就能在 B 端建出一个候选账号。
 */
export class AdminLoginDto {
  @ApiProperty({
    description: "运营账号（email 形态）",
    maxLength: 120,
    example: "haolin.lin@citybuddy.internal",
  })
  @IsString()
  @Length(1, 120)
  account!: string;

  @ApiProperty({
    description: "登录密码",
    maxLength: 128,
    example: "CityBuddy#Enterprise",
  })
  @IsString()
  @Length(1, 128)
  password!: string;
}

/** B 端运营登录返回的账号信息 —— 只三样，够判断「能不能进后台」。 */
export class AdminUserDto {
  @ApiProperty({ description: "用户 id", format: "uuid" })
  id!: string;

  @ApiProperty({ description: "昵称", example: "运营小助手" })
  nickname!: string;

  @ApiProperty({
    description: "角色列表 —— B 端据此判断是否具备运营角色",
    type: [String],
    enum: [...USER_ROLES],
    example: ["member", "operator"],
  })
  roles!: string[];
}

/**
 * B 端运营登录响应 —— 令牌 + 角色。
 *
 * ⚠️ **不回手机号 / 偏好 / 常住区**：B 端登录成功后运营要的是角色，不是 C 端资料。
 */
export class AdminLoginResponseDto extends AuthTokensDto {
  @ApiProperty({ description: "账号信息", type: AdminUserDto })
  user!: AdminUserDto;
}
