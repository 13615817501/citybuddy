<script setup lang="ts">
/**
 * 应用入口页 —— 只做**重定向**，不承载业务。
 *
 * ⚠️ **重定向放在这里而不是 `onLaunch`**：小程序端 `onLaunch` 时页面还没就绪，
 * `uni.redirectTo` 会失败（要等首个页面 onLoad）。
 */
import { onLoad } from "@dcloudio/uni-app";
import { useUserStore } from "@/stores/user";

onLoad(() => {
  // 已登录 → 活动广场页（`0008b` 起的主页面，设计稿 C02 的「首页」）；
  // 未登录 → 授权页
  const token = useUserStore().token;
  uni.redirectTo({
    url: token ? "/pages/plaza/index" : "/pages/auth/index",
  });
});
</script>

<template>
  <view class="page">
    <text class="placeholder">CityBuddy</text>
  </view>
</template>

<style scoped>
.page {
  min-height: 100vh;
  width: 100%;
  max-width: 100%;
  overflow-x: hidden;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #faf8ff;
}

.placeholder {
  font-size: 28rpx;
  color: #8a8f99;
}
</style>
