/**
 * 登录相关接口。
 *
 * **入参类型从 `@citybuddy/shared` 取**（跨端契约的事实源），
 * **出参类型从 `@citybuddy/api-client` 取**（由 OpenAPI 生成）——
 * 前端不手写任何接口类型。
 */
import { paths } from "@citybuddy/api-client";
import type { WechatLoginResponseDto } from "@citybuddy/api-client";
import type { WechatLoginRequest } from "@citybuddy/shared";
import { request } from "./client";

export const authApi = {
  /**
   * 微信授权登录。
   *
   * ⚠️ **本次提交的偏好标签与常住区域总是生效** ——
   * 后端建号时写入、回访时更新（`0008a-1` 修掉了原来「回访静默丢弃」的问题）。
   */
  loginWithWechat(payload: WechatLoginRequest) {
    return request<WechatLoginResponseDto>(paths.loginWechat, {
      method: "POST",
      data: payload,
      auth: false,
    });
  },
};
