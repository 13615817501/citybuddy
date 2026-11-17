/**
 * 行政区划 —— 「选常住区」的数据来源。
 *
 * ⚠️ **区划字典只有后端这一份**：前端不复制、不硬编码区名
 * （「临港」归 `310115` 这类约定一旦分叉就查不出来了）。
 */
import { paths } from "@citybuddy/api-client";
import type { AdministrativeDivisionDto } from "@citybuddy/api-client";
import { request } from "./client";

export const geoApi = {
  /** 可选的行政区划列表（城市在前，扁平）—— 公开接口 */
  listDistricts() {
    return request<AdministrativeDivisionDto[]>(paths.geoDistricts, {
      auth: false,
    });
  },
};
