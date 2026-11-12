import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PassportStrategy } from "@nestjs/passport";
import { ExtractJwt, Strategy } from "passport-jwt";
import type { AuthUser } from "../../common/decorators/current-user.decorator";

/**
 * JWT 校验策略。
 *
 * 令牌由 `AuthService` 用 `app.jwtSecret` 签发，载荷是 `{ sub, roles }`。
 * 校验通过后 passport 把 `validate()` 的返回值挂到 `request.user` ——
 * `RolesGuard` 读 `request.user.roles`、`@CurrentUser()` 读 `request.user.id`。
 *
 * 为什么 `secretOrKey` 在 `super()` 里直接给：
 * `PassportStrategy(...)` 是个 mixin 工厂，基类构造函数的参数类型 TS 静态推不出来，
 * 只能靠显式传参 —— 不能指望 DI 把它注进来。
 */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(config: ConfigService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: config.get<string>("app.jwtSecret", ""),
    });
  }

  /** 校验通过。返回值就是 `request.user`。 */
  validate(payload: { sub?: string; roles?: string[] }): AuthUser {
    return {
      id: payload.sub ?? "",
      roles: Array.isArray(payload.roles) ? payload.roles : [],
    };
  }
}
