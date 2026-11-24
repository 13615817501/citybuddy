import { z } from "zod";
import { PhoneSchema } from "./common";
import {
  PreferenceSubTagSchema,
  PreferenceTag,
  UserRole,
  UserSchema,
} from "./user";

/** 令牌对。 */
export const AuthTokensSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  /** 访问令牌剩余有效期（秒） */
  expiresIn: z.number().int().positive(),
});
export type AuthTokens = z.infer<typeof AuthTokensSchema>;

/**
 * 微信授权登录请求。
 *
 * **为什么手机号是可选的**：微信的 `code2session` **不返回手机号**，
 * 拿到手机号要走小程序单独的授权接口（且需要相应资质）。
 * 所以这里让用户手填，且不强制 —— 强制会让登录转化率塌下来。
 *
 * **为什么昵称是可选的**：小程序的 `getUserProfile` 已废弃，
 * 昵称只能由用户手输或用 `type="nickname"` 组件拿。缺省时后端回落成「用户XXXX」。
 */
export const WechatLoginRequestSchema = z.object({
  /** 小程序 `wx.login` 拿到的临时凭证 */
  code: z.string().min(1).max(256),
  nickname: z.string().min(1).max(50).optional(),
  avatarUrl: z.string().url().max(500).optional(),
  /** 中国大陆手机号（严格版，判定标准见 `PhoneSchema`） */
  phone: PhoneSchema.optional(),
  /** 偏好标签 —— 只接受 `PreferenceTag` 里的值（设计稿的细分标签由前端映射后提交） */
  preferenceTags: z
    .array(z.enum(PreferenceTag))
    .max(PreferenceTag.length)
    .optional(),
  /**
   * 偏好**细分标签**（设计稿上用户真正勾的那几个）—— 回显用。
   *
   * ⚠️ 给了它就以它为准（类目由服务端推导）；不给才用 `preferenceTags`。
   */
  preferenceSubTags: z.array(PreferenceSubTagSchema).max(13).optional(),
  /** 常住城市（行政区划代码，GB/T 2260） */
  homeCityCode: z.string().length(6).optional(),
  /** 常住区域（行政区划代码，GB/T 2260） */
  homeDistrictCode: z.string().length(6).optional(),
});
export type WechatLoginRequest = z.infer<typeof WechatLoginRequestSchema>;

/** 微信授权登录响应 —— 令牌 + 用户资料。 */
export const WechatLoginResponseSchema = z.object({
  ...AuthTokensSchema.shape,
  user: UserSchema,
});
export type WechatLoginResponse = z.infer<typeof WechatLoginResponseSchema>;

/**
 * B 端运营登录请求 —— **账号 + 密码**。
 *
 * ⚠️ **与 C 端登录是两条独立的入口**：C 端 `login/sms` 对陌生手机号会
 * **建号**，B 端**绝不建号** —— 否则任何账号 + 密码都能在 B 端建出一个候选账号。
 */
export const AdminLoginRequestSchema = z.object({
  /** 运营账号（email 形态） */
  account: z.string().min(1).max(120),
  /** 登录密码 */
  password: z.string().min(1).max(128),
});
export type AdminLoginRequest = z.infer<typeof AdminLoginRequestSchema>;

/**
 * B 端运营登录响应 —— 令牌 + **角色**。
 *
 * ⚠️ **只回三样**（id / nickname / roles），不回手机号、偏好、常住区 ——
 * B 端登录成功后运营要的是「我能不能进后台」，不是 C 端资料。
 * `roles` 必须回传：B 端要据此判断是不是运营角色，**不能**让前端解 JWT 自己判断
 * （那不是服务端裁决）。
 */
export const AdminLoginResponseSchema = z.object({
  ...AuthTokensSchema.shape,
  user: z.object({
    id: z.string().uuid(),
    nickname: z.string().min(1).max(50),
    roles: z.array(z.enum(UserRole)).default(["member"]),
  }),
});
export type AdminLoginResponse = z.infer<typeof AdminLoginResponseSchema>;
