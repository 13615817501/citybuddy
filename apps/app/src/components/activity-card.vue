<script setup lang="ts">
/**
 * 找局结果卡片（设计稿 C03 的「AI 匹配召回局」卡片）。
 *
 * ⚠️ **只渲染后端给的数据** —— 见 design.md D2 的逐条清单：
 *   · **不显示距离**（`ActivityDto` 没有距离字段，契约里也没有距离维度）
 *   · **不显示履约率 / 成局次数**（同样没有字段）
 *   · **匹配理由原样渲染那一句**（后端只给一句，不拆条、不编）
 *   · 团长没有头像字段 → 用**昵称首字**的圆形徽章，不假装是照片
 */
import { computed } from "vue";
import { iconUrl } from "@/constants/icons";
import { categoryLabel } from "@/constants/activity-categories";
import {
  creditLabel,
  formatActivityTime,
  formatFee,
  formatSeats,
  hostInitial,
  type DiscoveryItem,
} from "@/utils/discovery-view";

const props = defineProps<{
  item: DiscoveryItem;
  /** 筛选模式不显示契合度与匹配理由（筛选结果没有这两样） */
  showMatch?: boolean;
}>();

const emit = defineEmits<{ (event: "join", item: DiscoveryItem): void }>();

const categoryText = computed(() => categoryLabel(props.item.category));
const feeText = computed(() =>
  formatFee(props.item.feeMode, props.item.feeCents),
);
const timeText = computed(() =>
  formatActivityTime(props.item.scheduledAt, props.item.durationMinutes),
);
const seats = computed(() =>
  formatSeats(props.item.enrolledCount, props.item.capacity),
);
const hostInitialText = computed(() => hostInitial(props.item.hostNickname));
const creditText = computed(() =>
  creditLabel(
    props.item.hostCreditScore,
    props.item.hostRatingAverage,
    props.item.hostRatingCount,
  ),
);
const matchScore = computed(() => props.item.matchScore ?? 0);
</script>

<template>
  <view class="card cb-press">
    <!--
      契合度胶囊 —— 绝对定位在卡片**内部**（不是负偏移）。
      ⚠️ **不许用 `right: -92rpx` 这类负偏移做出血效果**：
      绝对定位的负偏移会撑大文档的可滚动区域 → 横向滚动条、右侧内容被截断。
    -->
    <view v-if="showMatch" class="card__score cb-gradient">
      <image class="ic card__score-icon" :src="iconUrl('autoAwesomeWhite')" />
      <text class="card__score-text">契合度 {{ matchScore }}%</text>
    </view>

    <!-- 封面 -->
    <view class="card__media">
      <image
        v-if="item.coverUrl"
        class="card__cover"
        :src="item.coverUrl"
        mode="aspectFill"
      />
      <view v-else class="card__cover card__cover--empty" />
      <!-- 底部渐变遮罩：让压在上面的胶囊始终可读 -->
      <view class="card__scrim" />
      <view class="card__pills">
        <view class="media-pill">
          <text class="media-pill__text">{{ categoryText }}</text>
        </view>
        <view class="media-pill media-pill--primary">
          <text class="media-pill__text">{{ feeText }}</text>
        </view>
      </view>
    </view>

    <!-- 正文 -->
    <view class="card__body">
      <text class="card__title">{{ item.title }}</text>

      <view class="card__time">
        <image class="ic card__time-icon" :src="iconUrl('schedule')" />
        <text class="card__time-text">{{ timeText }}</text>
      </view>

      <!--
        匹配理由 —— **只渲染后端那一句**。
        没有理由就整个区块不渲染（不是写一句「暂无理由」）。
      -->
      <view v-if="showMatch && item.matchReason" class="reason">
        <view class="reason__head">
          <image class="ic reason__icon" :src="iconUrl('stars')" />
          <text class="reason__title">AI 深度匹配推荐理由</text>
        </view>
        <text class="reason__text">{{ item.matchReason }}</text>
      </view>

      <!-- 团长 -->
      <view class="host">
        <view class="host__badge">
          <text class="host__initial">{{ hostInitialText }}</text>
        </view>
        <view class="host__text">
          <text class="host__name">{{ item.hostNickname }}</text>
          <text class="host__credit">{{ creditText }}</text>
        </view>
      </view>

      <!-- 名额 + 报名入口 -->
      <view class="card__foot">
        <view class="seats">
          <text class="seats__count">{{ seats.enrolled }}</text>
          <text
            v-if="seats.remaining"
            class="seats__left"
            :class="{ 'seats__left--tight': seats.tight }"
            >{{ seats.remaining }}</text
          >
        </view>
        <button class="join" @click="emit('join', item)">申请加入</button>
      </view>
    </view>
  </view>
</template>

<style scoped>
.card {
  position: relative;
  display: flex;
  flex-direction: column;
  border-radius: var(--cb-radius-lg);
  background: var(--cb-surface-container-lowest);
  box-shadow: 0 4rpx 16rpx rgba(15, 23, 42, 0.06);
  overflow: hidden;
}

/* 契合度胶囊 */
.card__score {
  position: absolute;
  top: 20rpx;
  right: 20rpx;
  z-index: 10;
  display: flex;
  align-items: center;
  gap: 6rpx;
  padding: 6rpx 20rpx;
  border-radius: 999rpx;
  box-shadow: 0 4rpx 12rpx rgba(15, 23, 42, 0.16);
}

.card__score-icon {
  width: 26rpx;
  height: 26rpx;
}

.card__score-text {
  font-size: var(--cb-font-label-sm);
  font-weight: 600;
  color: var(--cb-on-primary);
}

/* 封面 */
.card__media {
  position: relative;
  width: 100%;
  height: 276rpx;
  overflow: hidden;
}

.card__cover {
  width: 100%;
  height: 100%;
}

.card__cover--empty {
  background: var(--cb-surface-container);
}

/* 底部渐变遮罩 */
.card__scrim {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 140rpx;
  background: linear-gradient(to top, rgba(0, 0, 0, 0.32), rgba(0, 0, 0, 0));
}

.card__pills {
  position: absolute;
  left: 20rpx;
  bottom: 18rpx;
  display: flex;
  align-items: center;
  gap: 10rpx;
}

.media-pill {
  padding: 4rpx 16rpx;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.9);
}

.media-pill--primary {
  background: rgba(53, 37, 205, 0.92);
}

.media-pill__text {
  font-size: var(--cb-font-label-sm);
  font-weight: 600;
  color: var(--cb-on-surface);
}

.media-pill--primary .media-pill__text {
  color: var(--cb-on-primary);
}

/* 正文 */
.card__body {
  display: flex;
  flex-direction: column;
  gap: 14rpx;
  padding: var(--cb-space-lg);
}

.card__title {
  font-size: var(--cb-font-headline-sm);
  font-weight: 600;
  color: var(--cb-on-surface);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.card__time {
  display: flex;
  align-items: center;
  gap: 8rpx;
}

.card__time-icon {
  width: 26rpx;
  height: 26rpx;
}

.card__time-text {
  font-size: var(--cb-font-body-sm);
  color: var(--cb-on-surface-variant);
}

/* 匹配理由 */
.reason {
  display: flex;
  flex-direction: column;
  gap: 10rpx;
  padding: var(--cb-space-sm);
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container-low);
}

.reason__head {
  display: flex;
  align-items: center;
  gap: 8rpx;
}

.reason__icon {
  width: 28rpx;
  height: 28rpx;
}

.reason__title {
  font-size: var(--cb-font-label-sm);
  font-weight: 700;
  color: var(--cb-secondary);
}

.reason__text {
  font-size: var(--cb-font-body-sm);
  line-height: 22rpx;
  color: var(--cb-on-surface-variant);
}

/* 团长 */
.host {
  display: flex;
  align-items: center;
  gap: 12rpx;
}

.host__badge {
  width: 60rpx;
  height: 60rpx;
  border-radius: 999rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--cb-surface-container-high);
}

.host__initial {
  font-size: var(--cb-font-label-lg);
  font-weight: 700;
  color: var(--cb-on-surface-variant);
}

.host__text {
  display: flex;
  flex-direction: column;
}

.host__name {
  font-size: var(--cb-font-label-md);
  font-weight: 600;
  color: var(--cb-on-surface);
}

.host__credit {
  font-size: var(--cb-font-label-sm);
  color: var(--cb-on-surface-variant);
}

/* 底部：名额 + 报名 */
.card__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--cb-space-md);
  padding-top: 4rpx;
}

.seats {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
}

.seats__count {
  font-size: var(--cb-font-label-md);
  color: var(--cb-on-surface);
}

.seats__left {
  font-size: var(--cb-font-label-sm);
  color: var(--cb-on-surface-variant);
}

.seats__left--tight {
  color: var(--cb-error);
  font-weight: 600;
}

.join {
  flex-shrink: 0;
  height: 64rpx;
  margin: 0;
  padding: 0 32rpx;
  border: none;
  border-radius: 999rpx;
  background: var(--cb-primary);
  box-shadow: 0 6rpx 16rpx rgba(53, 37, 205, 0.2);
  font-size: var(--cb-font-label-md);
  font-weight: 600;
  line-height: 64rpx;
  color: var(--cb-on-primary);
}

.join::after {
  border: none;
}
</style>
