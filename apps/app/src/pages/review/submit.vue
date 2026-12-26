<script setup lang="ts">
/**
 * 评价提交页（0008c-2）。
 *
 * 展示某活动的全部参加者，每人一行：头像 / 昵称 / 星级选择 / 短评输入。
 * 提交时调用 PUT /activities/{activityId}/reviews/{revieweeId}。
 *
 * ⚠️ **防呆与幂等**：
 * - 提交按钮有 loading 防抖（防网络慢时重复提交）。
 * - 提交成功后，当前卡片标记为「已评价」。
 */
import { computed, ref } from "vue";
import { onLoad } from "@dcloudio/uni-app";
import type {
  ActivityParticipantDto,
  ActivityDto,
  ReviewDto,
} from "@citybuddy/api-client";
import { activityApi } from "@/api/activity";
import { enrollmentApi } from "@/api/enrollment";
import { reviewApi } from "@/api/review";
import { isUnauthorized } from "@/api/client";
import { useUserStore } from "@/stores/user";
import { ROUTE_PATH } from "@/utils/current-route";
import { useRouteParamSync } from "@/composables/use-route-param-sync";

const store = useUserStore();

const activityId = ref("");
const activity = ref<ActivityDto | null>(null);
const participants = ref<ActivityParticipantDto[]>([]);
const existingReviews = ref<ReviewDto[]>([]);

const loading = ref(true);
const failed = ref(false);
const errorText = ref("");

/** 每人的评价状态 */
interface ReviewState {
  userId: string;
  rating: number | null;
  comment: string;
  attended: boolean;
  submitting: boolean;
  submitted: boolean;
}

const reviewStates = ref<Map<string, ReviewState>>(new Map());

/** 全局提交中（防止同时提交多个） */
const globalSubmitting = ref(false);

async function loadData() {
  loading.value = true;
  failed.value = false;
  try {
    const [act, parts, reviews] = await Promise.all([
      activityApi.get(activityId.value),
      enrollmentApi.listParticipants(activityId.value),
      reviewApi.listByActivity(activityId.value),
    ]);
    activity.value = act;
    participants.value = parts;
    existingReviews.value = reviews;

    // 初始化每人的评价状态
    const states = new Map<string, ReviewState>();
    for (const p of parts) {
      const existing = reviews.find((r) => r.revieweeId === p.userId);
      states.set(p.userId, {
        userId: p.userId,
        rating: existing?.rating ?? null,
        comment: existing?.comment ?? "",
        attended: existing?.attended ?? true,
        submitting: false,
        submitted: !!existing,
      });
    }
    reviewStates.value = states;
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

onLoad((options) => {
  if (options?.activityId) {
    loadActivityById(options.activityId);
  } else {
    failed.value = true;
    errorText.value = "缺少活动 ID";
  }
});

/**
 * 载入（或切到）某个活动的评价页。
 *
 * ⚠️ **先把上一个活动的状态清空** ——
 * 页面实例被复用时（见 0017），上一个活动的**参加者名单**与
 * **已填的星级/短评**会**错挂**在这个活动上。
 *
 * ⚠️ **更严重的是提交**：评价提交用的是 `activityId.value`
 * ⇒ 不清就改 id，**会把评价提交到上一个活动去**。
 */
function loadActivityById(id: string) {
  resetState();
  if (id === "") {
    failed.value = true;
    errorText.value = "缺少活动 ID";
    return;
  }
  activityId.value = id;
  void loadData();
}

/** 把页面上的一切恢复到「还没加载」的状态。 */
function resetState() {
  activity.value = null;
  participants.value = [];
  existingReviews.value = [];
  reviewStates.value = new Map();
  loading.value = true;
  failed.value = false;
  errorText.value = "";
}

/**
 * 「链接指向的活动」与「页面上已加载的活动」对不上时，**重新加载**。
 *
 * ⚠️ 这一页**也**是「按 URL 取数」的页面 ⇒ 同样会被
 * 「同路由换 query 复用实例」打到（0017 的 tasks 3.1）。
 */
useRouteParamSync({
  routePath: ROUTE_PATH.reviewSubmit,
  paramName: "activityId",
  loaded: activityId,
  onChange: (id) => loadActivityById(id),
});

function getState(userId: string): ReviewState | undefined {
  return reviewStates.value.get(userId);
}

function setRating(userId: string, rating: number) {
  const state = getState(userId);
  if (state && !state.submitting) {
    state.rating = rating;
    state.attended = true;
  }
}

function setComment(userId: string, comment: string) {
  const state = getState(userId);
  if (state && !state.submitting) {
    state.comment = comment;
  }
}

/** 输入事件处理（模板不支持 TS 类型断言，提取为方法） */
function onCommentInput(userId: string, e: unknown) {
  const detail = (e as { detail?: { value?: string } }).detail;
  const value = detail?.value ?? "";
  setComment(userId, value);
}

function markAbsent(userId: string) {
  const state = getState(userId);
  if (state && !state.submitting) {
    state.attended = false;
    state.rating = null;
  }
}

/** 全部已评价（用于显示整体进度） */
const reviewedCount = computed(() => {
  let count = 0;
  for (const state of reviewStates.value.values()) {
    if (state.submitted) count++;
  }
  return count;
});

/**
 * 提交单人的评价 —— 带 loading 防抖。
 */
async function submitReview(userId: string) {
  const state = getState(userId);
  if (!state || state.submitting || globalSubmitting.value) return;

  // 校验：到场必须给评分
  if (state.attended && (state.rating === null || state.rating === undefined)) {
    uni.showToast({ title: "请选择评分", icon: "none" });
    return;
  }

  state.submitting = true;
  try {
    await reviewApi.submit(activityId.value, userId, {
      rating: state.attended ? state.rating : null,
      comment: state.comment || null,
      attended: state.attended,
    });
    state.submitted = true;
    uni.showToast({ title: "评价成功", icon: "success" });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "提交失败，请稍后重试";
    uni.showToast({ title: msg, icon: "none" });
  } finally {
    state.submitting = false;
  }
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
      <text class="header__title">评价参加者</text>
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
      </view>

      <template v-else-if="activity">
        <!-- 活动信息 -->
        <view class="activity-info">
          <text class="activity-info__title">{{ activity.title }}</text>
          <text class="activity-info__progress">
            已评价 {{ reviewedCount }} / {{ participants.length }} 人
          </text>
        </view>

        <!-- 参加者列表 -->
        <view class="list">
          <view
            v-for="p in participants"
            :key="p.userId"
            class="review-card"
            :class="{ 'review-card--done': getState(p.userId)?.submitted }"
          >
            <view class="review-card__header">
              <image
                v-if="p.userAvatarUrl"
                class="review-card__avatar"
                :src="p.userAvatarUrl"
                mode="aspectFill"
              />
              <view
                v-else
                class="review-card__avatar review-card__avatar--placeholder"
              >
                <text class="review-card__avatar-letter">{{
                  p.userNickname.charAt(0)
                }}</text>
              </view>
              <text class="review-card__name">{{ p.userNickname }}</text>
              <text
                v-if="getState(p.userId)?.submitted"
                class="review-card__badge"
              >
                已评价
              </text>
            </view>

            <!-- 星级选择 -->
            <view v-if="!getState(p.userId)?.submitted" class="rating-row">
              <text class="rating-row__label">评分：</text>
              <view class="stars">
                <text
                  v-for="star in 5"
                  :key="star"
                  class="star"
                  :class="{
                    'star--active': (getState(p.userId)?.rating ?? 0) >= star,
                  }"
                  @click="setRating(p.userId, star)"
                >
                  ★
                </text>
              </view>
            </view>

            <!-- 到场 / 未到场 -->
            <view v-if="!getState(p.userId)?.submitted" class="attend-row">
              <view
                class="attend-btn"
                :class="{ 'attend-btn--active': getState(p.userId)?.attended }"
                @click="
                  getState(p.userId) && (getState(p.userId)!.attended = true)
                "
              >
                <text class="attend-btn__text">到场</text>
              </view>
              <view
                class="attend-btn attend-btn--secondary"
                :class="{
                  'attend-btn--active-warn': !getState(p.userId)?.attended,
                }"
                @click="markAbsent(p.userId)"
              >
                <text class="attend-btn__text">未到场</text>
              </view>
            </view>

            <!-- 短评输入 -->
            <view v-if="!getState(p.userId)?.submitted" class="comment-row">
              <input
                class="comment-input"
                type="text"
                placeholder="写一句短评（可选，≤200字）"
                :value="getState(p.userId)?.comment ?? ''"
                maxlength="200"
                @input="onCommentInput(p.userId, $event)"
              />
            </view>

            <!-- 提交按钮 -->
            <view v-if="!getState(p.userId)?.submitted" class="submit-row">
              <view
                class="submit-btn"
                :class="{
                  'submit-btn--loading': getState(p.userId)?.submitting,
                }"
                @click="submitReview(p.userId)"
              >
                <text class="submit-btn__text">
                  {{
                    getState(p.userId)?.submitting ? "提交中..." : "提交评价"
                  }}
                </text>
              </view>
            </view>
          </view>
        </view>
      </template>
    </view>
  </view>
</template>

<style scoped>
.page {
  min-height: 100vh;
  background: var(--cb-background, #faf8ff);
  padding-bottom: 40rpx;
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

.activity-info {
  background: var(--cb-surface-container-lowest, #fff);
  border-radius: 24rpx;
  padding: 24rpx;
  margin-bottom: 24rpx;
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.activity-info__title {
  font-size: 28rpx;
  font-weight: 600;
  color: var(--cb-on-surface, #131b2e);
}

.activity-info__progress {
  font-size: 24rpx;
  color: var(--cb-on-surface-variant, #464555);
}

.list {
  display: flex;
  flex-direction: column;
  gap: 20rpx;
}

.review-card {
  background: var(--cb-surface-container-lowest, #fff);
  border-radius: 24rpx;
  padding: 24rpx;
  box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, 0.04);
}

.review-card--done {
  opacity: 0.7;
}

.review-card__header {
  display: flex;
  align-items: center;
  gap: 16rpx;
  margin-bottom: 20rpx;
}

.review-card__avatar {
  width: 64rpx;
  height: 64rpx;
  border-radius: 50%;
  flex-shrink: 0;
}

.review-card__avatar--placeholder {
  background: var(--cb-primary-container, #4f46e5);
  display: flex;
  align-items: center;
  justify-content: center;
}

.review-card__avatar-letter {
  color: white;
  font-size: 28rpx;
  font-weight: 600;
}

.review-card__name {
  font-size: 28rpx;
  font-weight: 600;
  color: var(--cb-on-surface, #131b2e);
  flex: 1;
}

.review-card__badge {
  background: var(--cb-tertiary-fixed, #6ffbbe);
  color: var(--cb-on-tertiary-fixed, #002113);
  font-size: 20rpx;
  padding: 4rpx 12rpx;
  border-radius: 12rpx;
  font-weight: 600;
}

.rating-row {
  display: flex;
  align-items: center;
  gap: 12rpx;
  margin-bottom: 16rpx;
}

.rating-row__label {
  font-size: 26rpx;
  color: var(--cb-on-surface-variant, #464555);
}

.stars {
  display: flex;
  gap: 8rpx;
}

.star {
  font-size: 40rpx;
  color: var(--cb-outline-variant, #c7c4d8);
}

.star--active {
  color: #f59e0b;
}

.attend-row {
  display: flex;
  gap: 12rpx;
  margin-bottom: 16rpx;
}

.attend-btn {
  padding: 10rpx 24rpx;
  border-radius: 16rpx;
  background: var(--cb-surface-container, #eaedff);
}

.attend-btn--active {
  background: var(--cb-primary, #3525cd);
}

.attend-btn--active-warn {
  background: var(--cb-error-container, #ffdad6);
}

.attend-btn__text {
  font-size: 24rpx;
  color: var(--cb-on-surface-variant, #464555);
}

.attend-btn--active .attend-btn__text {
  color: white;
  font-weight: 600;
}

.attend-btn--active-warn .attend-btn__text {
  color: var(--cb-error, #ba1a1a);
  font-weight: 600;
}

.comment-row {
  margin-bottom: 16rpx;
}

.comment-input {
  width: 100%;
  padding: 16rpx;
  border-radius: 16rpx;
  background: var(--cb-surface-container, #eaedff);
  font-size: 26rpx;
  color: var(--cb-on-surface, #131b2e);
  box-sizing: border-box;
}

.submit-row {
  display: flex;
  justify-content: flex-end;
}

.submit-btn {
  padding: 14rpx 32rpx;
  border-radius: 20rpx;
  background: var(--cb-primary, #3525cd);
}

.submit-btn--loading {
  opacity: 0.6;
}

.submit-btn__text {
  font-size: 26rpx;
  color: white;
  font-weight: 600;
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
}

.error__text {
  font-size: 28rpx;
  color: var(--cb-error, #ba1a1a);
}
</style>
