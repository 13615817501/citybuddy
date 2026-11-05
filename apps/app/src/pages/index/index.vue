<script setup lang="ts">
import { ref } from 'vue';
import { onShow, onPullDownRefresh } from '@dcloudio/uni-app';
import { helpersApi, parseHelper } from '@/api/client';
import type { Helper } from '@citybuddy/shared';
import HelperCard from '@/components/HelperCard.vue';

const helpers = ref<Helper[]>([]);
const loading = ref(false);
const error = ref<string | null>(null);
const empty = ref(false);

async function loadHelpers() {
  loading.value = true;
  error.value = null;
  empty.value = false;
  try {
    const res = await helpersApi.search({
      skills: 'moving,cleaning',
      latitude: 31.2304,
      longitude: 121.4737,
      radiusM: 5000,
      pageSize: 10,
    });
    // 外部数据先过 schema
    helpers.value = res.items.map(parseHelper);
    empty.value = helpers.value.length === 0;
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载失败';
  } finally {
    loading.value = false;
  }
}

onShow(() => {
  void loadHelpers();
});

onPullDownRefresh(async () => {
  await loadHelpers();
  uni.stopPullDownRefresh();
});
</script>

<template>
  <view class="page">
    <view class="header">
      <text class="title">附近能帮上忙的人</text>
      <text class="subtitle">AI 已按技能、距离与评分为你排序</text>
    </view>

    <!-- 加载态 -->
    <view v-if="loading" class="state">
      <text>正在为你匹配…</text>
    </view>

    <!-- 错误态 -->
    <view v-else-if="error" class="state error" @tap="loadHelpers">
      <text>{{ error }}</text>
      <text class="retry">点击重试</text>
    </view>

    <!-- 空态 -->
    <view v-else-if="empty" class="state">
      <text>附近暂时没有匹配帮手</text>
      <text class="retry">试试扩大搜索范围</text>
    </view>

    <!-- 成功态 -->
    <view v-else class="list">
      <HelperCard v-for="helper in helpers" :key="helper.id" :helper="helper" />
    </view>
  </view>
</template>

<style scoped>
.page {
  padding: 24rpx;
}
.header {
  padding: 32rpx 8rpx;
}
.title {
  display: block;
  font-size: 40rpx;
  font-weight: 600;
}
.subtitle {
  display: block;
  margin-top: 8rpx;
  color: #8a8f99;
  font-size: 26rpx;
}
.list {
  display: flex;
  flex-direction: column;
  gap: 20rpx;
}
.state {
  padding: 96rpx 0;
  text-align: center;
  color: #8a8f99;
}
.state.error {
  color: #d93026;
}
.retry {
  display: block;
  margin-top: 12rpx;
  color: #2f6fed;
  font-size: 26rpx;
}
</style>
