import { defineStore } from 'pinia';
import { ref } from 'vue';

const TOKEN_KEY = 'cb_token';
const PROFILE_KEY = 'cb_profile';

export interface UserProfile {
  id: string;
  nickname: string;
  avatarUrl: string | null;
}

export const useUserStore = defineStore('user', () => {
  const token = ref<string | null>(null);
  const profile = ref<UserProfile | null>(null);

  function setSession(accessToken: string, user: UserProfile) {
    token.value = accessToken;
    profile.value = user;
    // 只持久化必要字段，不要把整包塞进 storage
    uni.setStorageSync(TOKEN_KEY, accessToken);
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

  return { token, profile, setSession, clear, restore };
});
