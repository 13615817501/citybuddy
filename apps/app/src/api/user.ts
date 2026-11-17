/**
 * 我的资料与偏好。
 *
 * ⚠️ `updatePreferences` 只能改**自己**的 —— 后端从令牌取 userId，
 * 请求体里塞别人的 id 会被全局校验管道拒掉（422）。
 */
import { paths } from "@citybuddy/api-client";
import type { MeProfileDto, PreferencesDto } from "@citybuddy/api-client";
import type { UpdatePreferencesRequest } from "@citybuddy/shared";
import { request } from "./client";

export const userApi = {
  /** 我的资料（偏好、常住区域、信用分与评价概况） */
  me() {
    return request<MeProfileDto>(paths.me);
  },

  /** 更新我的偏好标签与常住区域 */
  updatePreferences(payload: UpdatePreferencesRequest) {
    return request<PreferencesDto>(paths.updatePreferences, {
      method: "PUT",
      data: payload,
    });
  },
};
