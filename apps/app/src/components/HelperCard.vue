<script setup lang="ts">
import type { Helper } from '@citybuddy/shared';

defineProps<{
  helper: Helper;
}>();

function formatDistance(m: number | null): string {
  if (m === null) return '';
  return m < 1000 ? `${m}m` : `${(m / 1000).toFixed(1)}km`;
}
</script>

<template>
  <view class="card">
    <view class="avatar">
      <image v-if="helper.avatarUrl" :src="helper.avatarUrl" class="avatar-img" mode="aspectFill" />
      <text v-else class="avatar-fallback">{{ helper.nickname.slice(0, 1) }}</text>
    </view>

    <view class="info">
      <view class="row">
        <text class="name">{{ helper.nickname }}</text>
        <text class="rating">★ {{ helper.rating.toFixed(1) }}</text>
      </view>
      <view class="row">
        <text v-for="skill in helper.skills" :key="skill" class="tag">{{ skill }}</text>
      </view>
      <text v-if="helper.distanceM !== null" class="distance">
        距离 {{ formatDistance(helper.distanceM) }}
      </text>
    </view>

    <view class="action">
      <text class="action-text">联系</text>
    </view>
  </view>
</template>

<style scoped>
.card {
  display: flex;
  align-items: center;
  gap: 20rpx;
  padding: 24rpx;
  background: #ffffff;
  border-radius: 16rpx;
}
.avatar {
  width: 96rpx;
  height: 96rpx;
  border-radius: 50%;
  overflow: hidden;
  background: #eef1f6;
  display: flex;
  align-items: center;
  justify-content: center;
}
.avatar-img {
  width: 100%;
  height: 100%;
}
.avatar-fallback {
  font-size: 36rpx;
  color: #8a8f99;
}
.info {
  flex: 1;
  min-width: 0;
}
.row {
  display: flex;
  align-items: center;
  gap: 12rpx;
  flex-wrap: wrap;
}
.name {
  font-size: 30rpx;
  font-weight: 600;
}
.rating {
  font-size: 24rpx;
  color: #f5a623;
}
.tag {
  padding: 4rpx 16rpx;
  font-size: 22rpx;
  color: #2f6fed;
  background: #eaf1ff;
  border-radius: 8rpx;
}
.distance {
  display: block;
  margin-top: 8rpx;
  font-size: 24rpx;
  color: #8a8f99;
}
.action {
  padding: 16rpx 32rpx;
  background: #2f6fed;
  border-radius: 999rpx;
  /* 触控目标不小于 44x44 */
  min-height: 88rpx;
  display: flex;
  align-items: center;
}
.action-text {
  color: #ffffff;
  font-size: 26rpx;
}
</style>
