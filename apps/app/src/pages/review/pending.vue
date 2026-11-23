<script setup lang="ts">
/**
 * 待评价活动列表页（0008c-2）。
 *
 * 展示当前用户作为团长、活动已结束、但尚未完成全部评价的活动。
 * 点击某个活动 → 跳转评价提交页。
 */
import { ref } from "vue";
import { onLoad } from "@dcloudio/uni-app";
import type { PendingReviewActivityListDto } from "@citybuddy/api-client";
import { userApi } from "@/api/user";
import { isUnauthorized } from "@/api/client";
import { useUserStore } from "@/stores/user";

const store = useUserStore();

const data = ref<PendingReviewActivityListDto>({ items: [] });
const loading = ref(true);
const failed = ref(false);
const errorText = ref("");

async function loadData() {
  loading.value = true;
  failed.value = false;
  try {
    data.value = await userApi.pendingReviews();
  } catch (error) {
    if (isUnauthorized(error)) {
      store.clear();
      uni.redirectTo({ url: "/pages/auth/index" });
      return;
    }
    failed.value = true;
    errorText.value =
      error instanceof Error ? error.message : "加载失败，请稍后重试";
  } finally {
    loading.value = false;
  }
}

onLoad(() => {
  loadData();
});

function goReview(activityId: string) {
  uni.navigateTo({ url: `/pages/review/submit?activityId=${activityId}` });
}

function formatDate(isoStr: string): string {
  const date = new Date(isoStr);
  return `${date.getMonth() + 1}/${date.getDate()} ${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function goBack() {
  uni.navigateBack();
}
</script>

<template>
  <view class="page">
    <!-- 顶部导航 -->
    <view class="header pt-safe">
      <view class="header__back" @click="goBack">
        <text class="header__back-icon">&lt;</text>
      </view>
      <text class="header__title">待评价</text>
      <view class="header__placeholder" />
    </view>

    <view class="content">
      <!-- 加载态 -->
      <view v-if="loading" class="loading">
        <text class="loading__text">加载中...</text>
      </view>

      <!-- 错误态 -->
      <view v-else-if="failed" class="error">
        <text class="error__text">{{ errorText }}</text>
        <view class="error__retry" @click="loadData">
          <text class="error__retry-text">重试</text>
        </view>
      </view>

      <!-- 空态 -->
      <view v-else-if="data.items.length === 0" class="empty">
        <text class="empty__text">暂无待评价的活动</text>
        <text class="empty__desc">已结束的活动评价完成后会出现在这里</text>
      </view>

      <!-- 列表 -->
      <view v-else class="list">
        <view
          v-for="item in data.items"
          :key="item.id"
          class="card"
          @click="goReview(item.id)"
        >
          <text class="card__title">{{ item.title }}</text>
          <view class="card__meta">
            <text class="card__meta-text"
              >结束时间：{{ formatDate(item.endsAt) }}</text
            >
          </view>
          <view class="card__progress">
            <text class="card__progress-text">
              已评价 {{ item.reviewedCount }} / {{ item.participantCount }} 人
            </text>
            <text class="card__action">去评价 &gt;</text>
          </view>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.page {
  min-height: 100vh;
  background: var(--cb-background, #faf8ff);
}

.header {
  position: sticky;
  top: 0;
  z-index: 40;
  height: 88rpx;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 24rpx;
  background: var(--cb-surface, #faf8ff);
  border-bottom: 1rpx solid rgba(199, 196, 216, 0.3);
}

.header__back {
  width: 64rpx;
  height: 64rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}

.header__back-icon {
  font-size: 36rpx;
  color: var(--cb-on-surface, #131b2e);
}

.header__title {
  font-size: 34rpx;
  font-weight: 600;
  color: var(--cb-on-surface, #131b2e);
}

.header__placeholder {
  width: 64rpx;
}

.content {
  padding: 24rpx;
}

.list {
  display: flex;
  flex-direction: column;
  gap: 20rpx;
}

.card {
  background: var(--cb-surface-container-lowest, #fff);
  border-radius: 24rpx;
  padding: 28rpx;
  box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, 0.04);
}

.card__title {
  font-size: 30rpx;
  font-weight: 600;
  color: var(--cb-on-surface, #131b2e);
  margin-bottom: 12rpx;
}

.card__meta {
  margin-bottom: 16rpx;
}

.card__meta-text {
  font-size: 24rpx;
  color: var(--cb-on-surface-variant, #464555);
}

.card__progress {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.card__progress-text {
  font-size: 24rpx;
  color: var(--cb-on-surface-variant, #464555);
}

.card__action {
  font-size: 26rpx;
  color: var(--cb-primary, #3525cd);
  font-weight: 600;
}

.empty {
  padding: 120rpx 40rpx;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12rpx;
}

.empty__text {
  font-size: 30rpx;
  color: var(--cb-on-surface-variant, #464555);
}

.empty__desc {
  font-size: 24rpx;
  color: var(--cb-on-surface-variant, #464555);
  opacity: 0.7;
}

.loading {
  padding: 120rpx;
  text-align: center;
}

.loading__text {
  font-size: 28rpx;
  color: var(--cb-on-surface-variant, #464555);
}

.error {
  padding: 120rpx 40rpx;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 20rpx;
}

.error__text {
  font-size: 28rpx;
  color: var(--cb-error, #ba1a1a);
}

.error__retry {
  padding: 12rpx 32rpx;
  background: var(--cb-primary, #3525cd);
  border-radius: 16rpx;
}

.error__retry-text {
  font-size: 26rpx;
  color: white;
  font-weight: 600;
}
</style>
