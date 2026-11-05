import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/** 标记接口为公开（跳过 JWT 校验）。默认所有接口都需要鉴权。 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
