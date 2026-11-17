import { defineStore } from "pinia";
import { ref } from "vue";
import type { UserProfileDto } from "@citybuddy/api-client";

const TOKEN_KEY = "cb_token";
const PROFILE_KEY = "cb_profile";

/**
 * 用户资料 —— **类型用 codegen 生成的 `UserProfileDto`**，
 * 前端不手写一份接口类型（手写的会与后端悄悄漂）。
 */
export type UserProfile = UserProfileDto;

export const useUserStore = defineStore("user", () => {
  const token = ref<string | null>(null);
  const profile = ref<UserProfile | null>(null);

  function setSession(accessToken: string, user: UserProfile) {
    token.value = accessToken;
    profile.value = user;
    // 只持久化必要字段，不要把整包塞进 storage
    uni.setStorageSync(TOKEN_KEY, accessToken);
    uni.setStorageSync(PROFILE_KEY, user);
  }

  /** 只更新资料（偏好 / 区域改了之后调用），不碰令牌。 */
  function applyProfile(user: UserProfile) {
    profile.value = user;
    uni.setStorageSync(PROFILE_KEY, user);
  }

  function clear() {
    token.value = null;
    profile.value = null;
    uni.removeStorageSync(TOKEN_KEY);
    uni.removeStorageSync(PROFILE_KEY);
  }

  /** 应用启动时恢复登录态 */
  function restore() {
    token.value = uni.getStorageSync(TOKEN_KEY) || null;
    profile.value = uni.getStorageSync(PROFILE_KEY) || null;
  }

  /** 偏好标签（活动类别） */
  function preferenceTags(): string[] {
    return profile.value?.preferenceTags ?? [];
  }

  /** 常住区域编码 */
  function districtCode(): string | null {
    return profile.value?.districtCode ?? null;
  }

  return {
    token,
    profile,
    setSession,
    applyProfile,
    clear,
    restore,
    preferenceTags,
    districtCode,
  };
});
