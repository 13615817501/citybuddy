<script setup lang="ts">
/**
 * 广场页的活动卡片（设计稿 C02 的「探索同城局」卡片）。
 *
 * ⚠️ **为什么不复用 `activity-card.vue`**：
 * 设计稿里 **C02 的卡片与 C03 的卡片本来就是两个设计** ——
 * C02 的卡片有「封面上的区域 pill / 费用 pill / 团长压封面 / 名额进度条」，
 * C03 的卡片有「契合度胶囊 / 匹配理由区 / 277rpx 封面」。
 * 硬合成一张 → 两边都不像设计稿。
 * → **两个组件，各按各的设计稿**（`0008b` 实现期补记）。
 *
 * ⚠️ **只显示后端给的数据**（design.md D2.2）：
 *   · 封面左上第二个 pill 设计稿写「距离 1.2km」——
 *     **契约里没有距离维度**，前端算出来的是前端自己编的 → **换成区域**；
 *   · 「AI 推荐：契合你的新手偏好与近程路线」是 `/discovery` 的 `matchReason`，
 *     **广场列表没有** → 换成活动的 `tags`（真实数据）。
 */
import { computed, ref, watch } from "vue";
import { iconUrl } from "@/constants/icons";
import { ACTIVITY_COVER_PLACEHOLDER } from "@/constants/placeholders";
import {
  formatActivityTime,
  formatFee,
  hostInitial,
} from "@/utils/discovery-view";
import {
  feeModeLabel,
  activityPlaceText,
  activityTypeLabel,
  plazaRegionPill,
  seatPercent,
  seatsHeadline,
} from "@/utils/activity-view";
import type { ActivityDto } from "@citybuddy/api-client";

const props = defineProps<{ item: ActivityDto }>();

const emit = defineEmits<{ (event: "open", item: ActivityDto): void }>();

/** 封面图地址（`coverUrl` 为 null 或加载失败 → 设计系统内的占位图）。 */
const coverSrc = ref(props.item.coverUrl ?? "");

watch(
  () => props.item.coverUrl,
  (value) => {
    coverSrc.value = value ?? "";
  },
);

function onCoverError() {
  coverSrc.value = "";
}

/** 封面左上那个胶囊 —— 设计稿是**标签式**文案（「羽毛球新手」），不是类目名。 */
const categoryText = computed(() => activityTypeLabel(props.item));
/** 封面左上第二个 pill —— **区域，不是距离**。 */
const regionText = computed(() => plazaRegionPill(props.item));
const feeText = computed(() =>
  formatFee(props.item.feeMode, props.item.feeCents),
);
const timeText = computed(() =>
  formatActivityTime(props.item.scheduledAt, props.item.durationMinutes),
);
const hostInitialText = computed(() => hostInitial(props.item.hostNickname));
/** 「信用分 98 · 官方活动」—— `hostCreditScore` 与 `isOfficial` 都有。 */
const hostTrustText = computed(() => {
  const score =
    typeof props.item.hostCreditScore === "number"
      ? `信用分 ${props.item.hostCreditScore}`
      : "信用分待定";
  return props.item.isOfficial ? `${score} · 官方活动` : score;
});
/** 席位：设计稿是「已报 3/4 人 …… 仅剩 1 席」+ 一条进度条。 */
const seats = computed(() =>
  seatsHeadline(props.item.enrolledCount, props.item.capacity),
);
const percent = computed(() =>
  seatPercent(props.item.enrolledCount, props.item.capacity),
);
/** 场地全名（设计稿那行：「滨江区高新网羽中心 2号场」）。 */
const placeText = computed(() => activityPlaceText(props.item));
/** 设计稿那一行 chip（「提供胶片机借拍 · 现场点单自结算」）→ 用真实的标签。 */
const tagText = computed(() => props.item.tags.join(" · "));
</script>

<template>
  <view class="pcard cb-press" @click="emit('open', item)">
    <!-- 封面 -->
    <view class="pcard__media">
      <image
        v-if="coverSrc"
        class="pcard__cover"
        :src="coverSrc"
        mode="aspectFill"
        @error="onCoverError"
      />
      <image
        v-else
        class="pcard__cover"
        :src="ACTIVITY_COVER_PLACEHOLDER"
        mode="aspectFill"
      />
      <view class="pcard__scrim" />

      <!-- 左上：类目 + 区域（**不是距离**） -->
      <view class="pcard__pills">
        <view class="pcard__pill">
          <text class="pcard__pill-text">{{ categoryText }}</text>
        </view>
        <view v-if="regionText" class="pcard__pill pcard__pill--dark">
          <image
            class="ic pcard__pill-icon"
            :src="iconUrl('place')"
            mode="aspectFit"
          />
          <text class="pcard__pill-text pcard__pill-text--dark">{{
            regionText
          }}</text>
        </view>
      </view>

      <!-- 右上：费用 -->
      <view class="pcard__fee">
        <text class="pcard__fee-text">{{ feeText }}</text>
      </view>

      <!-- 左下：团长 -->
      <view class="pcard__host">
        <view class="pcard__avatar">
          <text class="pcard__avatar-text">{{ hostInitialText }}</text>
        </view>
        <view class="pcard__host-text">
          <view class="pcard__host-name-row">
            <text class="pcard__host-name">团长：{{ item.hostNickname }}</text>
            <image
              class="ic pcard__host-verified"
              :src="iconUrl('verifiedUser')"
              mode="aspectFit"
            />
          </view>
          <text class="pcard__host-trust">{{ hostTrustText }}</text>
        </view>
      </view>
    </view>

    <!-- 正文 -->
    <view class="pcard__body">
      <text class="pcard__title">{{ item.title }}</text>

      <view class="pcard__meta">
        <view class="pcard__meta-item">
          <image
            class="ic pcard__meta-icon"
            :src="iconUrl('calendarMonth')"
            mode="aspectFit"
          />
          <text class="pcard__meta-text">{{ timeText }}</text>
        </view>
        <text class="pcard__dot">•</text>
        <view class="pcard__meta-item pcard__meta-item--grow">
          <image
            class="ic pcard__meta-icon"
            :src="iconUrl('place')"
            mode="aspectFit"
          />
          <text class="pcard__meta-text pcard__meta-text--ellipsis">{{
            placeText
          }}</text>
        </view>
      </view>

      <!-- 活动标签（设计稿那一行 chip） -->
      <view v-if="tagText" class="pcard__tag">
        <image
          class="ic pcard__tag-icon"
          :src="iconUrl('autoAwesome')"
          mode="aspectFit"
        />
        <text class="pcard__tag-text">{{ tagText }}</text>
      </view>

      <!-- 名额进度 + 费用模式 + 申请入局 -->
      <view class="pcard__foot">
        <view class="pcard__seats">
          <view class="pcard__seats-row">
            <text class="pcard__seats-count"
              >已报 {{ item.enrolledCount }}/{{ item.capacity }} 人</text
            >
            <text
              class="pcard__seats-left"
              :class="{ 'pcard__seats-left--tight': seats.tight }"
              >{{ seats.remaining }}</text
            >
          </view>
          <view class="pcard__bar">
            <view class="pcard__bar-fill" :style="`width: ${percent}%`" />
          </view>
        </view>
        <text class="pcard__fee-mode">{{ feeModeLabel(item.feeMode) }}</text>
        <button class="pcard__cta" @click.stop="emit('open', item)">
          申请入局
        </button>
      </view>
    </view>
  </view>
</template>

<style scoped>
.pcard {
  display: flex;
  flex-direction: column;
  border-radius: var(--cb-radius-lg);
  background: var(--cb-surface-container-lowest);
  box-shadow: 0 4rpx 20rpx -2rpx rgba(15, 23, 42, 0.05);
  overflow: hidden;
}

/* ---------------- 封面（设计稿 C02：176px ≈ 338rpx） ---------------- */
.pcard__media {
  position: relative;
  width: 100%;
  height: 338rpx;
  overflow: hidden;
}

.pcard__cover {
  width: 100%;
  height: 100%;
  display: block;
}

.pcard__scrim {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  bottom: 0;
  background: linear-gradient(
    to top,
    rgba(19, 27, 46, 0.86) 0%,
    rgba(19, 27, 46, 0.25) 42%,
    rgba(19, 27, 46, 0.05) 100%
  );
}

.pcard__pills {
  position: absolute;
  left: var(--cb-space-sm);
  top: var(--cb-space-sm);
  display: flex;
  align-items: center;
  gap: 8rpx;
  max-width: 70%;
}

.pcard__pill {
  display: flex;
  align-items: center;
  gap: 4rpx;
  padding: 4rpx 16rpx;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.92);
}

.pcard__pill--dark {
  background: rgba(19, 27, 46, 0.62);
}

.pcard__pill-icon {
  width: 20rpx;
  height: 20rpx;
}

.pcard__pill-text {
  font-size: var(--cb-font-label-sm);
  /* ⚠️ **行高收到字号**（原来用 `--cb-lh-label-sm` = 27rpx，字号只有 19rpx）：
     多出来的 8rpx 行距在胶囊里把字**顶到下面**。
     配合胶囊的 flex 居中，行高 = 字号 ⇒ 文字真正上下居中。 */
  line-height: 1;
  font-weight: 700;
  color: var(--cb-primary);
}

.pcard__pill-text--dark {
  color: #ffffff;
  font-weight: 600;
}

.pcard__fee {
  position: absolute;
  right: var(--cb-space-sm);
  top: var(--cb-space-sm);
  /* ⚠️ **上下留白**：行高收到字号后行盒变矮，4rpx 的上下内边距显得太挤
     （Owner 2026-12-29）⇒ 提到 8rpx，文字仍由 flex 居中。 */
  padding: 8rpx 16rpx;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.92);
  /* ⚠️ **上下居中**：胶囊里只有一个**行内** `<text>`，行内盒按基线排版 ⇒
     文字整体偏下（Owner 2026-12-29 指出）。
     ⇒ 胶囊改成 flex 居中 + 文字行高收到字号（见下）。 */
  display: flex;
  align-items: center;
  justify-content: center;
}

.pcard__fee-text {
  display: block;
  font-size: var(--cb-font-label-sm);
  line-height: 1;
  font-weight: 600;
  color: var(--cb-on-surface);
}

/* 团长（压在封面左下） */
.pcard__host {
  position: absolute;
  left: var(--cb-space-sm);
  bottom: var(--cb-space-sm);
  display: flex;
  align-items: center;
  gap: 10rpx;
}

.pcard__avatar {
  width: 52rpx;
  height: 52rpx;
  border-radius: 999rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--cb-surface-container-high);
  border: 2rpx solid rgba(255, 255, 255, 0.85);
  flex-shrink: 0;
}

.pcard__avatar-text {
  font-size: var(--cb-font-label-lg);
  line-height: var(--cb-lh-label-lg);
  font-weight: 700;
  color: var(--cb-on-surface-variant);
}

.pcard__host-text {
  display: flex;
  flex-direction: column;
}

.pcard__host-name-row {
  display: flex;
  align-items: center;
  gap: 4rpx;
}

.pcard__host-name {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  font-weight: 600;
  color: #ffffff;
}

.pcard__host-verified {
  width: 22rpx;
  height: 22rpx;
}

.pcard__host-trust {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  font-weight: 600;
  color: var(--cb-tertiary-fixed);
}

/* ---------------- 正文 ---------------- */
.pcard__body {
  display: flex;
  flex-direction: column;
  gap: var(--cb-space-sm);
  padding: var(--cb-space-md);
}

.pcard__title {
  font-size: var(--cb-font-headline-sm);
  line-height: var(--cb-lh-headline-sm);
  font-weight: 600;
  color: var(--cb-on-surface);
}

.pcard__meta {
  display: flex;
  align-items: center;
  gap: 10rpx;
}

.pcard__meta-item {
  display: flex;
  align-items: center;
  gap: 6rpx;
  min-width: 0;
}

.pcard__meta-item--grow {
  flex: 1;
  min-width: 0;
}

.pcard__meta-icon {
  width: 26rpx;
  height: 26rpx;
}

.pcard__meta-text {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
}

.pcard__meta-text--ellipsis {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.pcard__dot {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-outline);
}

.pcard__tag {
  display: inline-flex;
  align-items: center;
  gap: 6rpx;
  align-self: flex-start;
  padding: 6rpx 18rpx;
  border-radius: 999rpx;
  background: var(--cb-surface-container-low);
}

.pcard__tag-icon {
  width: 22rpx;
  height: 22rpx;
}

.pcard__tag-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-tertiary);
}

/* 底部：名额进度 + 费用模式 + 按钮 */
.pcard__foot {
  display: flex;
  align-items: center;
  gap: var(--cb-space-md);
  padding-top: var(--cb-space-sm);
  border-top: 1rpx solid var(--cb-surface-container);
}

.pcard__seats {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6rpx;
}

.pcard__seats-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8rpx;
}

.pcard__seats-count {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

.pcard__seats-left {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  font-weight: 700;
  color: var(--cb-primary);
}

.pcard__seats-left--tight {
  color: var(--cb-error);
}

.pcard__bar {
  width: 100%;
  height: 10rpx;
  border-radius: 999rpx;
  background: var(--cb-surface-container-high);
  overflow: hidden;
}

.pcard__bar-fill {
  height: 100%;
  border-radius: 999rpx;
  background: var(--cb-primary);
}

.pcard__fee-mode {
  flex-shrink: 0;
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

.pcard__cta {
  flex-shrink: 0;
  height: 60rpx;
  margin: 0;
  padding: 0 26rpx;
  border: none;
  border-radius: 999rpx;
  background: var(--cb-primary);
  font-size: var(--cb-font-label-md);
  font-weight: 700;
  line-height: 60rpx;
  color: var(--cb-on-primary);
}

.pcard__cta::after {
  border: none;
}
</style>
