import { Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PassportStrategy } from "@nestjs/passport";
import { ExtractJwt, Strategy } from "passport-jwt";
import type { AuthUser } from "../../common/decorators/current-user.decorator";
import { PrismaService } from "../../prisma/prisma.service";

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
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: config.get<string>("app.jwtSecret", ""),
    });
  }

  /**
   * 校验通过。返回值就是 `request.user`。
   *
   * ⚠️ **签名对了 ≠ 这个人还能用** —— 这里**必须查一次库**：
   *
   * 1. **账号已经被删**（注销、运营删号、清演示数据）→
   *    token 还没过期，但 `users` 里没这行了。
   *    → 不查的话，一路畅通到**写库时外键炸掉**（`enrollments_user_id_fkey`）→ **500**。
   *    → 这里回 **401**，前端 `isUnauthorized` 会清登录态、回授权页 → 用户重新登录。
   * 2. **账号已被封禁**（`status = BANNED`）→
   *    封禁判定原本**只在登录时**做（`auth.service.ts`），
   *    一个**没过期**的 token 照样能报名、评价 —— 封禁形同虚设。
   *    → 这里一并判掉（`bannedUntil` 为空 = 永久封禁；否则到期自动解封）。
   *
   * ⚠️ 代价是**每个鉴权请求多一次查询** —— MVP 期（百级用户、QPS 个位数）完全可接受；
   * 真到了要优化的规模，再上 Redis 缓存用户状态，不在这里提前过度设计。
   */
  async validate(payload: {
    sub?: string;
    roles?: string[];
  }): Promise<AuthUser> {
    const id = payload.sub ?? "";
    if (!id) {
      throw new UnauthorizedException({
        code: "UNAUTHORIZED",
        message: "登录状态无效，请重新登录",
      });
    }

    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, roles: true, status: true, bannedUntil: true },
    });
    if (!user) {
      // ⚠️ **账号已经不在了** —— 令牌还有效，但这个人已经没有了。
      // 回 401 而不是让它一路走到写库炸外键（那会变成 500，用户只看到「服务异常」）。
      throw new UnauthorizedException({
        code: "USER_NOT_FOUND",
        message: "账号不存在，请重新登录",
      });
    }

    const banned =
      user.status === "BANNED" &&
      (user.bannedUntil === null || user.bannedUntil.getTime() > Date.now());
    if (banned) {
      throw new UnauthorizedException({
        code: "USER_BANNED",
        message: "账号已被封禁",
      });
    }

    return {
      id: user.id,
      roles: Array.isArray(user.roles) ? user.roles : [],
    };
  }
}
