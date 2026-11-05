/**
 * ⚠️ 生成文件 —— 请勿手工编辑。
 * 由 `pnpm codegen` 依据 openapi.json 生成。
 */

export type HelperStatus = 'available' | 'busy' | 'offline';

export interface HelperDto {
  id: string;
  nickname: string;
  avatarUrl: string | null;
  status: HelperStatus;
  skills: string[];
  rating: number;
  ratingCount: number;
  distanceM: number | null;
}

export interface HelperListDto {
  items: HelperDto[];
  page: number;
  pageSize: number;
}

export interface ErrorDto {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}
