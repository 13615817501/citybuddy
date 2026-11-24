import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { ROLES_KEY } from "../decorators/roles.decorator";
import { IS_PUBLIC_KEY } from "../decorators/public.decorator";

export type Role = "member" | "host" | "operator" | "admin";

/**
 * 角色守卫 —— 读 `@Roles(...)` 标注的允许角色。
 *
 * ⚠️ **公开接口先放行**（`@Public()`）：
 * 没有这一步的话，「控制器类级标了 `@Roles` + 某个方法是公开的」这种组合
 * 会把公开接口一起拦掉 —— 而 `@Roles` 是**类级**标注（整个 C 端控制器都靠它
 * 限定运营账号进不去），公开方法（登录、区划、健康检查）恰恰住在这些控制器里。
 *
 * ⚠️ 没有 `@Roles` 标注时**放行**（不是拒绝）——
 * 角色限定是**按需开启**的开关，不是默认拒绝的策略。
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const required = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const request = context.switchToHttp().getRequest<{
      user?: { roles?: Role[] };
    }>();
    const userRoles = request.user?.roles ?? [];

    const ok = required.some((role) => userRoles.includes(role));
    if (!ok) {
      throw new ForbiddenException({
        code: "ROLE_REQUIRED",
        message: "没有访问该资源的权限",
      });
    }
    return true;
  }
}
