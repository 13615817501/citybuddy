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
import { computed, ref, watch } from "vue";
import { iconUrl, type IconName } from "@/constants/icons";
import { categoryLabel } from "@/constants/activity-categories";
import { ACTIVITY_COVER_PLACEHOLDER } from "@/constants/placeholders";
import {
  creditLabel,
  formatActivityTime,
  formatFee,
  formatSeats,
  hostInitial,
  type DiscoveryItem,
} from "@/utils/discovery-view";
import { activityRegionLabel } from "@/utils/activity-view";

const props = defineProps<{
  item: DiscoveryItem;
  /** 筛选模式不显示契合度与匹配理由（筛选结果没有这两样） */
  showMatch?: boolean;
}>();

/**
 * 点卡片 → 进详情页。
 *
 * ⚠️ **广场页与找局页共用这张卡片** —— 同一批活动在两个页面必须长得一样，
 * 所以不另做一张「广场专用卡片」。
 */
const emit = defineEmits<{ (event: "open", item: DiscoveryItem): void }>();

/**
 * 封面图地址。
 *
 * ⚠️ **字段是 `coverUrl`**（`ActivityDto.coverUrl: string | null`）——
 * 契约里**没有** `coverImageKey` / `coverImageUrl`；
 * `coverKey` 只出现在**上传响应**与**发局请求体**里，不是读侧的字段。
 *
 * ⚠️ **兜底必须有，而且要好看**：
 *   · 很多活动**根本没有封面**（`coverUrl` 为 null）；
 *   · 图片地址也可能**失效**（对象被删、链接过期）→ `@error` 也要兜。
 * 兜底**不能是一块灰底**（看着像「图没加载出来」），
 * 更不能留**破图图标**（小程序端没有那个图标，只有一个空框）→
 * 统一落到一张设计系统内的占位图。
 */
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

/**
 * 理由行的图标（设计稿 C03 用 📍💰🏸 三个 emoji）。
 *
 * ⚠️ **用图标不用 emoji**（0008a-1 的 D10.2 / 0008a-2 的 D11：emoji 是彩色的，
 * 与单色线性体系对不上）→ 位置 / 费用 / 偏好 各对应一个已���的图标。
 */
function reasonIcon(type: string | undefined): IconName {
  if (type === "location") return "place";
  if (type === "cost") return "payments";
  return "psychology";
}

/**
 * 所在**区域**（不是距离）。
 *
 * ⚠️ 契约里**没有距离维度** —— `ActivityQuery` 的 `latitude/longitude/radiusM`
 * 是「接了但不用」的假参数。→ 展示区域，不展示距离（design.md D2 / D3）。
 */
const regionText = computed(() => activityRegionLabel(props.item));
</script>

<template>
  <view class="card cb-press" @click="emit('open', item)">
    <!--
      契合度胶囊 —— 绝对定位在卡片**内部**（不是负偏移）。
      ⚠️ **不许用 `right: -92rpx` 这类负偏移做出血效果**：
      绝对定位的负偏移会撑大文档的可滚动区域 → 横向滚动条、右侧内容被截断。
    -->
    <view v-if="showMatch" class="card__score cb-gradient">
      <image class="ic card__score-icon" :src="iconUrl('autoAwesomeWhite')" />
      <text class="card__score-text">契合度 {{ matchScore }}%</text>
    </view>

    <!-- 封面（设计稿：卡片顶部一张占满宽度的大图） -->
    <view class="card__media">
      <image
        v-if="coverSrc"
        class="card__cover"
        :src="coverSrc"
        mode="aspectFill"
        @error="onCoverError"
      />
      <!-- 兜底：设计系统内的占位图（不是灰底、不是破图） -->
      <image
        v-else
        class="card__cover"
        :src="ACTIVITY_COVER_PLACEHOLDER"
        mode="aspectFill"
      />
      <!-- 底部渐变遮罩：让压在上面的胶囊始终可读 -->
      <view class="card__scrim" />
      <view class="card__pills">
        <view class="media-pill">
          <text class="media-pill__text">{{ categoryText }}</text>
        </view>
        <view v-if="item.isOfficial" class="media-pill media-pill--official">
          <text class="media-pill__text">官方</text>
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
        所在**区域**（不是距离）——
        ⚠️ 契约里没有距离维度，前端不算距离（design.md D3）。
        没有更细的区域信息时**整行不渲染**（不编地名）。
      -->
      <view v-if="regionText" class="card__time">
        <image class="ic card__time-icon" :src="iconUrl('place')" />
        <text class="card__time-text card__time-text--region">{{
          regionText
        }}</text>
      </view>

      <!--
        匹配理由 —— **只渲染后端那一句**。
        没有理由就整个区块不渲染（不是写一句「暂无理由」）。
      -->
      <!--
        理由区 —— 设计稿 C03 是**多行**结构化理由：
        📍 位置 / 💰 费用 / 🏸 偏好，每行前面一个图标。
        后端给的 `matchReasons` 就是这些行（**每条都是真实字段的复述**）。
        ⚠️ **距离那行不做** —— PRD 明写「理由中不出现公里数」。
        ⚠️ 后端那句 `matchReason`（AI 写的整句）**保留**在多行下面。
      -->
      <view
        v-if="showMatch && (item.matchReasons?.length || item.matchReason)"
        class="reason"
      >
        <view class="reason__head">
          <image class="ic reason__icon" :src="iconUrl('stars')" />
          <text class="reason__title">AI 深度匹配推荐理由</text>
        </view>
        <view
          v-for="(reason, index) in item.matchReasons ?? []"
          :key="index"
          class="reason__row"
        >
          <image
            class="ic reason__row-icon"
            :src="iconUrl(reasonIcon(reason.type))"
            mode="aspectFit"
          />
          <text class="reason__row-text">{{ reason.text }}</text>
        </view>
        <text v-if="item.matchReason" class="reason__text">{{
          item.matchReason
        }}</text>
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
        <button class="join" @click.stop="emit('open', item)">申请加入</button>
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
  line-height: var(--cb-lh-label-sm);
  font-weight: 600;
  color: var(--cb-on-primary);
}

/* 封面
 *
 * ⚠️ **高度严格还原设计稿**：C03 的卡片封面是 `h-36` = 144px = **277rpx**
 * （750rpx = 屏幕宽 → 1px ≈ 1.923rpx）。
 * 用户 2026-11-18 拍板「严格还原设计稿」——
 * 别为了「一屏多露一张」把它改小（那是拿设计换便利）。
 */
.card__media {
  position: relative;
  width: 100%;
  height: 277rpx;
  overflow: hidden;
  /* 顶部圆角（卡片自身有 overflow:hidden，这里再显式给一份，双保险） */
  border-radius: var(--cb-radius-lg) var(--cb-radius-lg) 0 0;
}

.card__cover {
  width: 100%;
  height: 100%;
  display: block;
}

/* 封面上的渐变遮罩 —— 设计稿：`bg-gradient-to-t from-surface-container-lowest
   via-transparent to-black/30`
   → **底部发白**（融进卡片正文，类目与费用胶囊压在上面仍然可读）
   → **顶部压暗**（给「契合度」胶囊做对比）
   ⚠️ 方向反了的话，占位图会被压成灰扑扑的一块。 */
.card__scrim {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  bottom: 0;
  background: linear-gradient(
    to top,
    rgba(255, 255, 255, 0.94) 0%,
    rgba(255, 255, 255, 0) 40%,
    rgba(0, 0, 0, 0.28) 100%
  );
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
  /* ⚠️ **上下留白**：行高收到字号后行盒变矮，4rpx 显得太挤（Owner 2026-12-29）⇒ 8rpx */
  padding: 8rpx 16rpx;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.9);
  /* ⚠️ **上下居中**（与广场卡片的费用胶囊同一口径，Owner 2026-12-29）：
     胶囊里是行内 `<text>`，行内盒按基线排版 ⇒ 文字偏下。
     ⇒ flex 居中 + 文字行高收到字号。 */
  display: flex;
  align-items: center;
  justify-content: center;
}

.media-pill--primary {
  background: rgba(53, 37, 205, 0.92);
}

/* 官方活动徽章（`isOfficial` 是**活动级**标记，契约里有） */
.media-pill--official {
  background: rgba(0, 110, 75, 0.92);
}

.media-pill--official .media-pill__text {
  color: #ffffff;
}

.media-pill__text {
  display: block;
  font-size: var(--cb-font-label-sm);
  /* ⚠️ **行高收到字号**（原来 27rpx 行高 / 19rpx 字号 ⇒ 字被顶到下面） */
  line-height: 1;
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
  line-height: var(--cb-lh-headline-sm);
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
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
}

/* 区域可能很长 → 单行省略，别把卡片撑宽 */
.card__time-text--region {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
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
  line-height: var(--cb-lh-label-sm);
  font-weight: 700;
  color: var(--cb-secondary);
}

.reason__row {
  display: flex;
  align-items: flex-start;
  gap: 8rpx;
}

.reason__row-icon {
  width: 26rpx;
  height: 26rpx;
  margin-top: 2rpx;
}

.reason__row-text {
  flex: 1;
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
}

.reason__text {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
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
  line-height: var(--cb-lh-label-lg);
  font-weight: 700;
  color: var(--cb-on-surface-variant);
}

.host__text {
  display: flex;
  flex-direction: column;
}

.host__name {
  font-size: var(--cb-font-label-md);
  line-height: var(--cb-lh-label-md);
  font-weight: 600;
  color: var(--cb-on-surface);
}

.host__credit {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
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
  line-height: var(--cb-lh-label-md);
  color: var(--cb-on-surface);
}

.seats__left {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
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
