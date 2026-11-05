import { SetMetadata } from '@nestjs/common';
import type { Role } from '../guards/roles.guard';

export const ROLES_KEY = 'roles';

/** 限制可访问的角色。 */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
