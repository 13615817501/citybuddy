<script setup lang="ts">
/**
 * C 端个人中心页（设计稿 C06，0008c-2）。
 *
 * 数据面板：信用分 / 评价均分与条数 / 成局次数（hostedCount，后端聚合）。
 * 我的活动：两栏 tab（我参与的 / 我发起的）。
 * 待评价入口：跳待评价活动列表。
 *
 * ⚠️ **成局次数直接用 hostedCount** —— 不许前端用 attendedCount 映射。
 * ⚠️ **导出报名表**：H5 用 location.href，小程序用 wx.downloadFile + wx.openDocument。
 */
import { computed, ref } from "vue";
import { onLoad } from "@dcloudio/uni-app";
import type {
  ActivityDto,
  MeProfileDto,
  MyEnrollmentDto,
  PendingReviewActivityListDto,
} from "@citybuddy/api-client";
import { activityApi } from "@/api/activity";
import { enrollmentApi } from "@/api/enrollment";
import { userApi } from "@/api/user";
import { ApiError, isUnauthorized } from "@/api/client";
import { activityStatusLabel } from "@/constants/activity-status";
import { toMyEnrollmentViewItems } from "@/utils/enrollment-view";
import { useUserStore } from "@/stores/user";
import AppTabbar from "@/components/app-tabbar.vue";

const store = useUserStore();

// ── 数据 ──
const profile = ref<MeProfileDto | null>(null);
const pendingReviews = ref<PendingReviewActivityListDto>({ items: [] });
const myEnrollments = ref<MyEnrollmentDto[]>([]);
const hostedActivities = ref<ActivityDto[]>([]);

const loading = ref(true);
const failed = ref(false);
const errorText = ref("");

/** 我的活动：当前 tab（participated / hosted） */
const activeTab = ref<"participated" | "hosted">("participated");

// ── 加载 ──
async function loadData() {
  loading.value = true;
  failed.value = false;
  try {
    const [me, pending, enrollments, hosted] = await Promise.all([
      userApi.me(),
      userApi.pendingReviews(),
      enrollmentApi.listMine(),
      activityApi.hostedByMe(),
    ]);
    profile.value = me;
    pendingReviews.value = pending;
    myEnrollments.value = enrollments;
    hostedActivities.value = hosted.items;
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

// ── 计算属性 ──
const pendingCount = computed(() => pendingReviews.value.items.length);

/**
 * 我参与的活动（只展示未取消的）。
 *
 * ⚠️ **展示规则收在 `toMyEnrollmentViewItems` 里**（可单测）——
 * 标题取「当前值」、活动被删时给占位文案、状态是中文。
 */
const participatedItems = computed(() =>
  toMyEnrollmentViewItems(myEnrollments.value),
);

/** 评价均分展示：null 时显示「暂无评价」 */
const ratingDisplay = computed(() => {
  if (!profile.value) return { text: "暂无评价", hasRating: false };
  if (profile.value.ratingAverage === null) {
    return { text: "暂无评价", hasRating: false };
  }
  return {
    text: profile.value.ratingAverage.toFixed(1),
    hasRating: true,
  };
});

// ── 导航 ──
function onTabbarNavigate(key: string) {
  const routes: Record<string, string> = {
    plaza: "/pages/plaza/index",
    discovery: "/pages/discovery/index",
    create: "/pages/create/index",
    profile: "/pages/profile/index",
  };
  const url = routes[key];
  if (url) uni.redirectTo({ url });
}

function goPendingReviews() {
  uni.navigateTo({ url: "/pages/review/pending" });
}

/**
 * 导出报名表 —— 跨端适配。
 *
 * ⚠️ H5 用 location.href 触发下载；
 * ⚠️ 小程序用 wx.downloadFile + wx.openDocument。
 */
async function exportEnrollments(activityId: string) {
  try {
    const { url } = await enrollmentApi.exportEnrollments(activityId);
    // #ifdef H5
    window.location.href = url;
    // #endif
    // #ifdef MP-WEIXIN
    uni.downloadFile({
      url,
      success: (res) => {
        if (res.statusCode === 200) {
          uni.openDocument({
            filePath: res.tempFilePath,
            fileType: "csv",
            showMenu: true,
            fail: () => {
              uni.showToast({ title: "打开文件失败", icon: "none" });
            },
          });
        }
      },
      fail: () => {
        uni.showToast({ title: "下载失败", icon: "none" });
      },
    });
    // #endif
    // #ifdef APP-PLUS
    uni.showToast({ title: "导出功能请在小程序或H5使用", icon: "none" });
    // #endif
  } catch (error) {
    const msg = error instanceof Error ? error.message : "导出失败，请稍后重试";
    uni.showToast({ title: msg, icon: "none" });
  }
}

/**
 * 判断活动是否已结束（可导出报名表）。
 */
function isActivityEnded(activity: ActivityDto): boolean {
  const endsAt = new Date(activity.scheduledAt);
  endsAt.setMinutes(endsAt.getMinutes() + activity.durationMinutes);
  return endsAt <= new Date();
}

function goToActivityDetail(activityId: string) {
  uni.navigateTo({ url: `/pages/activity-detail/index?id=${activityId}` });
}

/**
 * 活动**是否已经开始** —— 与后端 `cancel()` 的判定**完全一致**
 * （`now >= scheduledAt` 就算「已开始」，见 `activity.service.ts` 的注释）。
 *
 * ⚠️ 两边不一致 ⇒ 会出现「页面说还能取消、点下去后端说已开始」的矛盾。
 */
function hasActivityStarted(activity: ActivityDto): boolean {
  return new Date(activity.scheduledAt).getTime() <= Date.now();
}

/**
 * 这个活动**能不能取消**（能不能点「取消活动」）。
 *
 * - **已取消 / 已下架 / 已结束** ⇒ 不能（后端也会拒）；
 * - **已开始** ⇒ 不能，但**按钮仍然显示** —— 点它会明确告诉用户
 *   「活动已开始，无法取消」，而不是让按钮凭空消失（用户会以为是 bug）。
 */
function canCancelActivity(activity: ActivityDto): boolean {
  return !["cancelled", "offline", "completed"].includes(activity.status);
}

/** 取消我发起的活动（个人中心「我发起的」列表项右侧）。 */
async function cancelActivity(activity: ActivityDto) {
  // ① 已开始 ⇒ **不调接口**，直接说明（后端也会拒，但前端先拦一道更省事）
  if (hasActivityStarted(activity)) {
    uni.showToast({
      title: "活动已开始，无法取消",
      icon: "none",
      mask: false,
    });
    return;
  }

  // ② 二次确认 —— 取消**不可恢复**，而且已经报名的人会白跑一趟
  const confirmed = await new Promise<boolean>((resolve) => {
    uni.showModal({
      title: "取消活动",
      content: "取消后不可恢复，已经报名的搭子会白跑一趟。确认取消？",
      confirmText: "确认取消",
      cancelText: "再想想",
      success: (res) => resolve(!!res.confirm),
      fail: () => resolve(false),
    });
  });
  if (!confirmed) return;

  try {
    await activityApi.cancel(activity.id);
    // ⚠️ **就地更新状态，不重新拉列表** ——
    // 后端的「我发起的」列表**不含已取消**（`hostedByMe` 的既有过滤），
    // 重新拉 ⇒ 这一行会**凭空消失**，用户看不到「已取消」，
    // 像是活动被系统删了。就地更新才是真实结果。
    activity.status = "cancelled";
    uni.showToast({ title: "已取消", icon: "none", mask: false });
  } catch (error) {
    // 后端的错误码才是准的（ACTIVITY_ALREADY_STARTED / ACTIVITY_NOT_HOST / …）
    const message =
      error instanceof ApiError && error.code === "ACTIVITY_ALREADY_STARTED"
        ? "活动已开始，无法取消"
        : "取消失败，请稍后重试";
    uni.showToast({ title: message, icon: "none", mask: false });
  }
}
</script>

<template>
  <view class="page">
    <!-- 顶部导航 -->
    <view class="header pt-safe">
      <text class="header__title">个人中心</text>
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

      <!-- 数据 -->
      <template v-else-if="profile">
        <!-- 用户信息卡 -->
        <view class="card">
          <view class="user-row">
            <image
              v-if="profile.avatarUrl"
              class="avatar"
              :src="profile.avatarUrl"
              mode="aspectFill"
            />
            <view v-else class="avatar avatar--placeholder">
              <text class="avatar__letter">{{
                profile.nickname.charAt(0)
              }}</text>
            </view>
            <view class="user-info">
              <text class="user-name">{{ profile.nickname }}</text>
              <text class="user-location" v-if="profile.city">
                {{ profile.city
                }}<text v-if="profile.district"> · {{ profile.district }}</text>
              </text>
            </view>
          </view>
        </view>

        <!-- 信用资产卡 -->
        <view class="card">
          <view class="section-title">
            <text class="section-title__text">履约信用资产</text>
          </view>
          <view class="credit-score">
            <text class="credit-score__value">{{ profile.creditScore }}</text>
            <text class="credit-score__label">信用分</text>
          </view>
          <view class="stats-grid">
            <view class="stat-item">
              <text class="stat-item__value">{{ profile.hostedCount }}</text>
              <text class="stat-item__label">成局次数</text>
            </view>
            <view class="stat-item">
              <text class="stat-item__value">
                {{ Math.round(profile.fulfillmentRate * 100) }}%
              </text>
              <text class="stat-item__label">履约率</text>
            </view>
            <view class="stat-item">
              <text class="stat-item__value">
                {{ ratingDisplay.text
                }}<text v-if="ratingDisplay.hasRating" class="stat-item__star"
                  >★</text
                >
              </text>
              <text class="stat-item__label">
                {{
                  ratingDisplay.hasRating
                    ? `${profile.ratingCount}条好评`
                    : "暂无评价"
                }}
              </text>
            </view>
          </view>
        </view>

        <!-- 待评价入口 -->
        <view
          v-if="pendingCount > 0"
          class="card card--action"
          @click="goPendingReviews"
        >
          <view class="action-row">
            <text class="action-row__text">待评价闭环</text>
            <view class="badge">
              <text class="badge__text">{{ pendingCount }} 个待评价</text>
            </view>
          </view>
          <text class="action-row__desc"
            >活动结束后，请为同局搭子打分，沉淀同行互信记录</text
          >
        </view>

        <!-- 我的活动 tab -->
        <view class="card">
          <view class="tabs">
            <view
              class="tab"
              :class="{ 'tab--active': activeTab === 'participated' }"
              @click="activeTab = 'participated'"
            >
              <text class="tab__text">我参与的</text>
            </view>
            <view
              class="tab"
              :class="{ 'tab--active': activeTab === 'hosted' }"
              @click="activeTab = 'hosted'"
            >
              <text class="tab__text">我发起的</text>
            </view>
          </view>

          <!-- 我参与的 -->
          <view v-if="activeTab === 'participated'" class="list">
            <view v-if="participatedItems.length === 0" class="empty">
              <text class="empty__text">还没有参与过活动，去广场看看？</text>
            </view>
            <view
              v-for="item in participatedItems"
              :key="item.activityId"
              class="list-item"
            >
              <!--
                ⚠️ **整行可点击** → 活动详情页（0015）。
                ⚠️ **活动已被删除时仍可点击** —— 详情页会给空态，
                不展示任何旧内容（比「点了没反应」好）。
              -->
              <view
                class="list-item__info"
                @click="goToActivityDetail(item.activityId)"
              >
                <text class="list-item__title">{{ item.title }}</text>
                <text v-if="item.startsAtText" class="list-item__status">
                  {{ item.startsAtText }} · {{ item.statusText }}
                </text>
                <text v-else class="list-item__status">{{
                  item.statusText
                }}</text>
              </view>
            </view>
          </view>

          <!-- 我发起的 -->
          <view v-if="activeTab === 'hosted'" class="list">
            <view v-if="hostedActivities.length === 0" class="empty">
              <text class="empty__text">还没有发起过活动</text>
            </view>
            <view
              v-for="activity in hostedActivities"
              :key="activity.id"
              class="list-item"
            >
              <view
                class="list-item__info"
                @click="goToActivityDetail(activity.id)"
              >
                <text class="list-item__title">{{ activity.title }}</text>
                <text class="list-item__status">
                  {{ new Date(activity.scheduledAt).toLocaleDateString() }}
                  · {{ activityStatusLabel(activity.status) }}
                </text>
              </view>
              <!--
                已结束 ⇒ 导出报名表；未开始 ⇒ 取消活动。
                ⚠️ 两者**互斥**（已结束的活动早就开始了）⇒ 同一个位置放两个按钮，
                不叠在一起。
              -->
              <view
                v-if="isActivityEnded(activity)"
                class="list-item__action"
                @click.stop="exportEnrollments(activity.id)"
              >
                <text class="list-item__action-text">导出报名表</text>
              </view>
              <view
                v-else-if="canCancelActivity(activity)"
                class="list-item__action list-item__action--danger"
                @click.stop="cancelActivity(activity)"
              >
                <text class="list-item__action-text">取消活动</text>
              </view>
            </view>
          </view>
        </view>
      </template>
    </view>

    <!-- 底部导航 -->
    <AppTabbar current="profile" @navigate="onTabbarNavigate" />
  </view>
</template>

<style scoped>
.page {
  min-height: 100vh;
  background: var(--cb-background, #faf8ff);
  padding-bottom: 120rpx;
}

.header {
  position: sticky;
  top: 0;
  z-index: 40;
  height: 88rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--cb-surface, #faf8ff);
  border-bottom: 1rpx solid rgba(199, 196, 216, 0.3);
}

.header__title {
  font-size: 34rpx;
  font-weight: 600;
  color: var(--cb-on-surface, #131b2e);
}

.content {
  padding: 24rpx;
  display: flex;
  flex-direction: column;
  gap: 24rpx;
}

.card {
  background: var(--cb-surface-container-lowest, #fff);
  border-radius: 24rpx;
  padding: 32rpx;
  box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, 0.04);
}

.card--action {
  cursor: pointer;
}

.user-row {
  display: flex;
  align-items: center;
  gap: 24rpx;
}

.avatar {
  width: 96rpx;
  height: 96rpx;
  border-radius: 50%;
  flex-shrink: 0;
}

.avatar--placeholder {
  background: var(--cb-primary-container, #4f46e5);
  display: flex;
  align-items: center;
  justify-content: center;
}

.avatar__letter {
  color: white;
  font-size: 40rpx;
  font-weight: 600;
}

.user-info {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
}

.user-name {
  font-size: 32rpx;
  font-weight: 600;
  color: var(--cb-on-surface, #131b2e);
}

.user-location {
  font-size: 24rpx;
  color: var(--cb-on-surface-variant, #464555);
}

.section-title {
  margin-bottom: 20rpx;
}

.section-title__text {
  font-size: 28rpx;
  font-weight: 600;
  color: var(--cb-on-surface, #131b2e);
}

.credit-score {
  display: flex;
  align-items: baseline;
  gap: 8rpx;
  margin-bottom: 24rpx;
}

.credit-score__value {
  font-size: 56rpx;
  font-weight: 800;
  color: var(--cb-primary, #3525cd);
}

.credit-score__label {
  font-size: 24rpx;
  color: var(--cb-on-surface-variant, #464555);
}

.stats-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 16rpx;
}

.stat-item {
  background: var(--cb-surface-container, #eaedff);
  border-radius: 16rpx;
  padding: 16rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}

.stat-item__value {
  font-size: 36rpx;
  font-weight: 800;
  color: var(--cb-primary, #3525cd);
}

.stat-item__star {
  font-size: 24rpx;
}

.stat-item__label {
  font-size: 22rpx;
  color: var(--cb-on-surface-variant, #464555);
  margin-top: 4rpx;
}

.action-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8rpx;
}

.action-row__text {
  font-size: 28rpx;
  font-weight: 600;
  color: var(--cb-on-surface, #131b2e);
}

.action-row__desc {
  font-size: 24rpx;
  color: var(--cb-on-surface-variant, #464555);
}

.badge {
  background: var(--cb-error-container, #ffdad6);
  padding: 4rpx 16rpx;
  border-radius: 20rpx;
}

.badge__text {
  font-size: 22rpx;
  color: var(--cb-on-error-container, #ba1a1a);
  font-weight: 600;
}

.tabs {
  display: flex;
  gap: 16rpx;
  margin-bottom: 24rpx;
}

.tab {
  padding: 12rpx 24rpx;
  border-radius: 20rpx;
  background: var(--cb-surface-container, #eaedff);
}

.tab--active {
  background: var(--cb-primary, #3525cd);
}

.tab__text {
  font-size: 26rpx;
  color: var(--cb-on-surface-variant, #464555);
}

.tab--active .tab__text {
  color: white;
  font-weight: 600;
}

.list {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}

.list-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16rpx;
  background: var(--cb-surface-container-low, #f2f3ff);
  border-radius: 16rpx;
}

.list-item__info {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
  flex: 1;
}

.list-item__title {
  font-size: 26rpx;
  color: var(--cb-on-surface, #131b2e);
}

.list-item__status {
  font-size: 22rpx;
  color: var(--cb-on-surface-variant, #464555);
}

.list-item__action {
  padding: 8rpx 16rpx;
  background: var(--cb-primary, #3525cd);
  border-radius: 12rpx;
}

/**
 * 「取消活动」是**破坏性操作** —— 与「导出报名表」那种中性操作要**区分开**
 * （颜色不同，用户一眼能分出「点下去会发生什么」）。
 */
.list-item__action--danger {
  background: var(--cb-error);
}

.list-item__action-text {
  font-size: 22rpx;
  color: white;
  font-weight: 600;
}

.empty {
  padding: 32rpx;
  text-align: center;
}

.empty__text {
  font-size: 26rpx;
  color: var(--cb-on-surface-variant, #464555);
}

.loading {
  padding: 80rpx;
  text-align: center;
}

.loading__text {
  font-size: 28rpx;
  color: var(--cb-on-surface-variant, #464555);
}

.error {
  padding: 80rpx;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16rpx;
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
