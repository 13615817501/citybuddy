import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { ROLES_KEY } from "../decorators/roles.decorator";

export type Role = "member" | "host" | "operator" | "admin";

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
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
