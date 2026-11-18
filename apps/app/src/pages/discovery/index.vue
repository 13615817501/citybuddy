<script setup lang="ts">
/**
 * C 端 AI 找局页（设计稿 C03）。
 *
 * ⚠️ **这个页面只显示后端给的数据** —— 设计稿是**视觉稿不是数据稿**，
 * 它画了 6 个契约里没有的东西（距离 / 难度 / 性别 chip / 头像 / 履约率 / 成局次数）。
 * 逐条处置见 [`design.md`](../../../../openspec/changes/0008a-2-c-discovery/design.md) D2。
 *
 * ⚠️ **初始检索词只从服务端的 `preferenceSubTags` 读**，
 * 绝不按 `preferenceTags`（类目）反推 —— 反推会把「点了 1 个」摊成「4 个都选中」
 * （`0008a-1` 踩过的坑）。
 */
import { computed, ref } from "vue";
import { onLoad } from "@dcloudio/uni-app";
import type { DiscoveryIntentDto } from "@citybuddy/api-client";
import { discoveryApi } from "@/api/discovery";
import { userApi } from "@/api/user";
import { isUnauthorized } from "@/api/client";
import { useUserStore } from "@/stores/user";
import { iconUrl } from "@/constants/icons";
import { buildInitialQuery } from "@/utils/initial-query";
import { intentChips } from "@/utils/discovery-intent";
import { deriveResultState, type DiscoveryItem } from "@/utils/discovery-view";
import ActivityCard from "@/components/activity-card.vue";
import AppTabbar from "@/components/app-tabbar.vue";

const store = useUserStore();

/** 页面模式：`ai` = AI 匹配结果；`filter` = 普通条件筛选结果。 */
type Mode = "ai" | "filter";

const query = ref("");
const mode = ref<Mode>("ai");
const loading = ref(false);
const failed = ref(false);
const errorText = ref("");
/** 有没有发起过搜索 —— 用来区分「还没搜」与「搜了但没有结果」。 */
const searched = ref(false);

/** 两份结果分开存 —— 「回到 AI 匹配」要能把 AI 那份原样拿回来。 */
const aiItems = ref<DiscoveryItem[]>([]);
const filterItems = ref<DiscoveryItem[]>([]);

const intent = ref<DiscoveryIntentDto | null>(null);
const degraded = ref(false);
const coldStart = ref(false);
const summary = ref("");
/** 端到端用时（前端自测）—— ⚠️ 不是服务端召回耗时，标签写「用时」。 */
const elapsedMs = ref(0);

const items = computed(() =>
  mode.value === "ai" ? aiItems.value : filterItems.value,
);

const state = computed(() =>
  deriveResultState({
    searched: searched.value,
    loading: loading.value,
    failed: failed.value,
    itemCount: items.value.length,
  }),
);

const chips = computed(() => intentChips(intent.value));

/**
 * 快捷意图 chip。
 *
 * ⚠️ **只放后端真能用的维度**：
 *   · 「周六下午」→ 时间段（`latestHour`）
 *   · 「<常住区>」→ 地点（`district`）；**用用户的常住区，不硬编码地名**
 *   · 「50元内」  → 预算（`budgetCents`）
 *   · 「新手友好」→ 无结构维度，但进 query 文本帮语义通道命中
 * ⚠️ **不放**「2km内」「仅限女生」—— 契约里既没有距离维度也没有性别维度，
 * 点了什么都不会变，用户会以为是自己没找到。
 */
const quickChips = computed(() => {
  const district = store.profile?.district?.trim();
  return ["周六下午", district || "就近", "50元内", "新手友好"];
});

onLoad(async () => {
  await refreshProfile();
  /**
   * 预填（**不自动搜索** —— 用户得看得见、改得动，再按搜索）。
   *
   * ⚠️ **别用服务端回显覆盖用户刚做的选择** ——
   * `refreshProfile()` 是**异步**的，用户可能已经在输入框里写东西了；
   * 这里一落地就把 `query` 整个换掉 → **用户刚写的字被抹掉**
   * （界面回到预填的样子，用户以为自己没点上）。
   *
   * → 用户动过输入框就不预填。
   * （同一个坑 `0008a-1` 在偏好页踩过一次 —— `0008a-1` 的 D10.1 与
   * 「别用服务端回显覆盖用户刚做的选择」都写着这条。）
   */
  if (query.value.trim() === "") {
    query.value = buildInitialQuery(store.profile);
  }
});

/**
 * 读回账号上已保存的偏好与常住区。
 *
 * ⚠️ `GET /users/me` 返回的 `MeProfileDto` 比登录响应的 `UserProfileDto`
 * 少 `status` / `roles` —— **逐字段合并**，不能直接把 me 塞进 store。
 */
async function refreshProfile() {
  if (!store.token) return;
  try {
    const me = await userApi.me();
    const profile = store.profile;
    if (!profile) return;
    store.applyProfile({
      ...profile,
      nickname: me.nickname,
      avatarUrl: me.avatarUrl,
      creditScore: me.creditScore,
      preferenceTags: me.preferenceTags,
      preferenceSubTags: me.preferenceSubTags,
      city: me.city,
      district: me.district,
      cityCode: me.cityCode,
      districtCode: me.districtCode,
    });
  } catch (error) {
    if (isUnauthorized(error)) {
      store.clear();
      uni.redirectTo({ url: "/pages/auth/index" });
    }
  }
}

/** 追加快捷意图 —— **不覆盖**用户已输入的内容。 */
function onQuickChip(text: string) {
  const current = query.value.trim();
  if (current.includes(text)) return;
  query.value = current ? `${current}，${text}` : text;
}

function onReset() {
  query.value = "";
}

async function onSearch() {
  const q = query.value.trim();
  if (!q) {
    toast("先说说你想找什么样的活动");
    return;
  }
  mode.value = "ai";
  loading.value = true;
  failed.value = false;
  errorText.value = "";
  searched.value = true;

  const startedAt = Date.now();
  try {
    const res = await discoveryApi.discover({ query: q, limit: 10 });
    elapsedMs.value = Date.now() - startedAt;
    aiItems.value = res.items ?? [];
    intent.value = res.intent ?? null;
    degraded.value = Boolean(res.degraded);
    coldStart.value = Boolean(res.coldStart);
    summary.value = res.summary ?? "";
  } catch (error) {
    aiItems.value = [];
    handleError(error);
  } finally {
    loading.value = false;
  }
}

/**
 * 「转为筛选」/「回到 AI 匹配」。
 *
 * ⚠️ **筛选走 `GET /activities`（不调 AI）** —— 这才是 PRD 说的「普通条件筛选」。
 * 参数只用意图里的**结构维度**：类目 + 城市（+ 意图给出的绝对日期）。
 * ⚠️ **不传 `keyword`**（子串匹配，整句自然语言会一条都匹配不到）、
 * **不传坐标**（后端当前根本没用那几个参数，传了是假参数）。
 */
async function onToggleFilter() {
  if (mode.value === "filter") {
    mode.value = "ai";
    return;
  }
  loading.value = true;
  failed.value = false;
  errorText.value = "";
  searched.value = true;
  try {
    const res = await discoveryApi.listActivities({
      category: intent.value?.categories?.[0]?.toLowerCase(),
      city: store.profile?.city ?? undefined,
      date: intent.value?.dateFrom,
      pageSize: 20,
    });
    filterItems.value = res.items ?? [];
    mode.value = "filter";
  } catch (error) {
    handleError(error);
  } finally {
    loading.value = false;
  }
}

/** 「申请加入」—— 详情页与报名交互归 `0008b`，本期只说明尚未上线。 */
function onJoin() {
  toast("详情页即将上线，先看看这个局合不合适");
}

/** 「让 AI 为你一键发起此局」—— 发局页归 `0008c`。 */
function onCreateEvent() {
  toast("发局功能即将上线");
}

/** 底部导航里尚未上线的入口。 */
function onTabDisabled(label: string) {
  toast(`${label}功能即将上线`);
}

/**
 * 「设置」→ 偏好设置页（已登录态就是偏好设置）。
 *
 * ⚠️ 用 `navigateTo` 不用 `redirectTo` —— 找局页是主页面，
 * 换掉它用户就回不来了；`navigateTo` 把偏好设置**压栈**，
 * 那边顶栏有返回箭头（`pages/auth/index` 的 `canGoBack`）。
 */
function onOpenSettings() {
  uni.navigateTo({ url: "/pages/auth/index" });
}

function handleError(error: unknown) {
  if (isUnauthorized(error)) {
    store.clear();
    toast("登录已过期，请重新登录");
    setTimeout(() => uni.redirectTo({ url: "/pages/auth/index" }), 800);
    return;
  }
  failed.value = true;
  errorText.value =
    error instanceof Error && error.message
      ? error.message
      : "网络异常，请稍后重试";
}

/**
 * 提示 —— **原生 `uni.showToast` + `mask: false`**。
 *
 * ⚠️ 默认的 mask 会盖一层全屏遮罩，提示期间用户点不了别处。
 * ⚠️ **别为一句提示自建 Toast 组件** —— 组件 + store + 每页挂载，代价远大于收益。
 */
function toast(title: string) {
  uni.showToast({ title, icon: "none", mask: false });
}
</script>

<template>
  <view class="page">
    <!-- 顶栏（固定） -->
    <view class="topbar">
      <text class="topbar__title">AI 智能寻局</text>
      <!--
        「设置」入口 —— 跳到偏好设置页（已登录态）。
        ⚠️ 登录后的落点变成了找局页，**偏好设置就得有个入口**，
        否则用户改了偏好就再也回不去了（`0008c` 的「我的」还没上线）。
      -->
      <view class="topbar__action" @click="onOpenSettings">
        <image class="ic" :src="iconUrl('tune')" mode="aspectFit" />
      </view>
    </view>

    <!--
      内容用**页面原生滚动**，不用 `scroll-view` ——
      底部导航是 `position: fixed`，放在 `scroll-view` 里会被自己的滚动容器裁掉。
      设计稿要的正是「固定顶栏 + 内容滚动」。
    -->
    <view class="content">
      <!-- 环境光斑（用 transform 移位，不撑宽文档） -->
      <view class="cb-glow glow--a" />
      <view class="cb-glow glow--b" />

      <!-- 标题 -->
      <view class="intro">
        <view class="intro__row">
          <text class="intro__title">AI 意图理解与混合召回</text>
        </view>
        <text class="intro__sub"
          >pgvector 语义向量 + 实时距离时段混合检索引擎</text
        >
      </view>

      <!-- 输入卡 -->
      <view class="composer cb-glass">
        <view class="composer__head">
          <view class="composer__status">
            <view
              class="composer__dot"
              :class="{ 'composer__dot--busy': loading }"
            />
            <text class="composer__status-text">{{
              loading ? "正在理解意图…" : "自然语言意图理解"
            }}</text>
          </view>
          <view class="composer__reset" @click="onReset">
            <image class="ic" :src="iconUrl('refresh')" mode="aspectFit" />
            <text class="composer__reset-text">重置</text>
          </view>
        </view>

        <textarea
          v-model="query"
          class="composer__input"
          style="height: 160rpx"
          :maxlength="200"
          placeholder="输入你想做的事、时间偏好、预算或特殊需求..."
        />

        <view class="composer__foot">
          <button
            class="cta cb-gradient cb-press"
            :disabled="loading"
            @click="onSearch"
          >
            <image
              class="ic cta__icon"
              :src="iconUrl('rocketLaunch')"
              mode="aspectFit"
            />
            <text class="cta__text">全城寻局</text>
          </button>
        </view>
      </view>

      <!-- 快捷意图 -->
      <view class="quick">
        <view class="quick__head">
          <image
            class="ic quick__icon"
            :src="iconUrl('psychology')"
            mode="aspectFit"
          />
          <text class="quick__title">热门意图快捷填充</text>
        </view>
        <scroll-view class="quick__row" scroll-x :show-scrollbar="false">
          <view class="quick__row-inner">
            <view
              v-for="chip in quickChips"
              :key="chip"
              class="quick__chip cb-press"
              @click="onQuickChip(chip)"
            >
              <text class="quick__chip-text">{{ chip }}</text>
            </view>
          </view>
        </scroll-view>
      </view>

      <!-- 意图回显（**只渲染后端给了的维度**） -->
      <view v-if="chips.length > 0" class="intent">
        <image
          class="ic intent__icon"
          :src="iconUrl('psychology')"
          mode="aspectFit"
        />
        <view class="intent__body">
          <text class="intent__title">AI 已识别并提取检索图谱</text>
          <view class="intent__tags">
            <view
              v-for="chip in chips"
              :key="chip.key"
              class="intent__tag"
              :class="{ 'intent__tag--accent': chip.key === 'budget' }"
            >
              <text class="intent__tag-text"
                >{{ chip.dimension }}：{{ chip.value }}</text
              >
            </view>
          </view>
        </view>
      </view>

      <!-- 降级 / 冷启动：都要**看得见** -->
      <view v-if="degraded" class="notice notice--warn">
        <text class="notice__text"
          >AI 服务暂时不可用，已按条件为你筛选（下面的结果按匹配度排序）</text
        >
      </view>
      <view v-if="coldStart" class="notice">
        <text class="notice__text"
          >活动较少，已优先展示官方活动与高信用分局长的局</text
        >
      </view>

      <!-- 结果 -->
      <view v-if="state === 'loading'" class="state">
        <text class="state__text">正在为你寻局…</text>
      </view>

      <view v-else-if="state === 'error'" class="state state--error">
        <text class="state__text">{{
          errorText || "寻局失败，请稍后重试"
        }}</text>
        <button class="state__retry" @click="onSearch">重试</button>
      </view>

      <view v-else-if="state === 'empty'" class="state">
        <text class="state__text">{{
          summary || "暂时没有符合条件的活动，要不要自己发起一个？"
        }}</text>
      </view>

      <view v-else-if="state === 'success'" class="results">
        <view class="results__head">
          <view class="results__title-row">
            <text class="results__title">{{
              mode === "ai" ? "AI 匹配召回局" : "条件筛选结果"
            }}</text>
            <text class="results__count">精选 {{ items.length }} 场</text>
          </view>
          <!-- ⚠️ 前端自测的**端到端**用时，不是服务端召回耗时 -->
          <text v-if="mode === 'ai'" class="results__elapsed"
            >用时 {{ elapsedMs }}ms</text
          >
        </view>

        <ActivityCard
          v-for="item in items"
          :key="item.id"
          :item="item"
          :show-match="mode === 'ai'"
          @join="onJoin"
        />
      </view>

      <!-- 转为筛选 / 回到 AI 匹配 -->
      <view v-if="state === 'success'" class="filter-tip">
        <image
          class="ic filter-tip__icon"
          :src="iconUrl('tune')"
          mode="aspectFit"
        />
        <text class="filter-tip__text">{{
          mode === "ai"
            ? "若未匹配到满意的局，可一键为您转为普通条件筛选"
            : "当前是普通条件筛选结果，不依赖 AI"
        }}</text>
        <text class="filter-tip__action" @click="onToggleFilter">{{
          mode === "ai" ? "转为筛选" : "回到 AI 匹配"
        }}</text>
      </view>

      <!-- 发局引导 -->
      <view class="create">
        <view class="create__badge cb-gradient">
          <image
            class="ic create__icon"
            :src="iconUrl('addTask')"
            mode="aspectFit"
          />
        </view>
        <text class="create__title">没有完全符合期望的局？</text>
        <text class="create__sub"
          >不用等别人组！基于您刚才输入的偏好，AI 可秒级为您生成专属活动</text
        >
        <button class="create__btn cb-press" @click="onCreateEvent">
          <text class="create__btn-text">让 AI 为你一键发起此局</text>
        </button>
      </view>
    </view>

    <!-- 底部导航（**固定在页面根级**） -->
    <AppTabbar current="discovery" @disabled="onTabDisabled" />
  </view>
</template>

<style scoped>
.page {
  min-height: 100vh;
  background: var(--cb-surface);
  color: var(--cb-on-surface);
}

/* ---------------- 顶栏 ---------------- */
.topbar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 50;
  height: 108rpx;
  padding-top: env(safe-area-inset-top, 0px);
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(250, 248, 255, 0.85);
  backdrop-filter: blur(40rpx);
  -webkit-backdrop-filter: blur(40rpx);
  box-shadow: 0 2rpx 16rpx rgba(0, 0, 0, 0.03);
}

.topbar__title {
  font-size: var(--cb-font-headline-sm);
  line-height: var(--cb-lh-headline-sm);
  font-weight: 700;
  color: var(--cb-on-surface);
}

/* 顶栏右侧的「设置」入口 */
.topbar__action {
  position: absolute;
  right: var(--cb-space-lg);
  display: flex;
  align-items: center;
  justify-content: center;
  width: 64rpx;
  height: 64rpx;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.8);
  box-shadow: 0 2rpx 16rpx rgba(0, 0, 0, 0.04);
}

.topbar__action .ic {
  width: 32rpx;
  height: 32rpx;
}

/* ---------------- 内容 ---------------- */
.content {
  position: relative;
  padding: 132rpx var(--cb-space-lg)
    calc(env(safe-area-inset-bottom, 0px) + 180rpx);
  display: flex;
  flex-direction: column;
  gap: var(--cb-space-lg);
}

/* 环境光斑 —— 用 transform 移位，不撑宽文档 */
.glow--a {
  top: -92rpx;
  left: 0;
  width: 431rpx;
  height: 431rpx;
  background: rgba(138, 76, 252, 0.15);
  transform: translateX(-123rpx);
}

.glow--b {
  top: 240rpx;
  left: 0;
  width: 461rpx;
  height: 461rpx;
  background: rgba(79, 70, 229, 0.15);
  transform: translateX(300rpx);
}

/* ---------------- 标题 ---------------- */
.intro {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
  margin-top: var(--cb-space-md);
}

.intro__row {
  display: flex;
  align-items: center;
  gap: var(--cb-space-xs);
}

.intro__title {
  font-size: var(--cb-font-headline-md);
  line-height: var(--cb-lh-headline-md);
  font-weight: 600;
  color: var(--cb-on-surface);
}

.intro__sub {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

/* ---------------- 输入卡 ---------------- */
.composer {
  display: flex;
  flex-direction: column;
  gap: var(--cb-space-md);
  padding: var(--cb-space-lg);
  border-radius: var(--cb-radius-lg);
}

.composer__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.composer__status {
  display: flex;
  align-items: center;
  gap: 10rpx;
  padding: 4rpx 20rpx;
  border-radius: 999rpx;
  background: var(--cb-surface-container-high);
}

.composer__dot {
  width: 12rpx;
  height: 12rpx;
  border-radius: 999rpx;
  background: var(--cb-tertiary);
}

.composer__dot--busy {
  opacity: 0.4;
}

.composer__status-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  font-weight: 600;
  color: var(--cb-on-surface-variant);
}

.composer__reset {
  display: flex;
  align-items: center;
  gap: 6rpx;
  padding: 8rpx 4rpx;
}

.composer__reset .ic {
  width: 26rpx;
  height: 26rpx;
}

.composer__reset-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

/* 输入框
 *
 * ⚠️ **高度要显式给** —— uni-app 的 `textarea` 默认很高（约 300rpx+），
 * 不给高度的话输入卡会空出一大块。
 * 高度走 `style` 属性（uni-app 会把它套到内层真正的 textarea 上），
 * 这里的 `height` 只兜底。
 */
.composer__input {
  width: 100%;
  height: 160rpx;
  min-height: 160rpx;
  font-size: var(--cb-font-body-md);
  line-height: var(--cb-lh-body-md);
  color: var(--cb-on-surface);
  background: transparent;
}

.composer__foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
}

.cta {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--cb-space-sm);
  height: 84rpx;
  margin: 0;
  padding: 0 var(--cb-space-lg);
  border: none;
  border-radius: 999rpx;
  box-shadow: 0 24rpx 48rpx -12rpx rgba(79, 70, 229, 0.25);
}

.cta::after {
  border: none;
}

.cta__icon {
  width: 34rpx;
  height: 34rpx;
}

.cta__text {
  font-size: var(--cb-font-label-lg);
  line-height: var(--cb-lh-label-lg);
  font-weight: 600;
  color: var(--cb-on-primary);
}

/* ---------------- 快捷意图 ---------------- */
.quick {
  display: flex;
  flex-direction: column;
  gap: var(--cb-space-xs);
}

.quick__head {
  display: flex;
  align-items: center;
  gap: 6rpx;
  padding: 0 4rpx;
}

.quick__icon {
  width: 26rpx;
  height: 26rpx;
}

.quick__title {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

.quick__row {
  width: 100%;
  white-space: nowrap;
}

.quick__row-inner {
  display: inline-flex;
  align-items: center;
  gap: var(--cb-space-sm);
  padding: 4rpx 4rpx 8rpx;
}

.quick__chip {
  flex-shrink: 0;
  padding: 10rpx 24rpx;
  border-radius: 999rpx;
  background: var(--cb-surface-container-lowest);
  box-shadow: 0 2rpx 8rpx rgba(15, 23, 42, 0.06);
}

.quick__chip-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  font-weight: 600;
  color: var(--cb-on-surface);
}

/* ---------------- 意图胶囊 ---------------- */
.intent {
  display: flex;
  align-items: flex-start;
  gap: var(--cb-space-xs);
  padding: var(--cb-space-sm);
  border-radius: var(--cb-radius-lg);
  background: rgba(226, 231, 255, 0.8);
}

.intent__icon {
  width: 34rpx;
  height: 34rpx;
  margin-top: 4rpx;
}

.intent__body {
  display: flex;
  flex-direction: column;
  gap: 10rpx;
  min-width: 0;
}

.intent__title {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  font-weight: 700;
  color: var(--cb-primary);
}

.intent__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 10rpx;
}

.intent__tag {
  padding: 4rpx 12rpx;
  border-radius: var(--cb-radius-sm);
  background: var(--cb-surface-container-lowest);
}

.intent__tag--accent {
  background: var(--cb-tertiary-fixed);
}

.intent__tag-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface);
}

/* ---------------- 提示条 ---------------- */
.notice {
  padding: var(--cb-space-sm) var(--cb-space-md);
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container-high);
}

.notice--warn {
  background: var(--cb-error-container);
}

.notice__text {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
}

.notice--warn .notice__text {
  color: var(--cb-error);
}

/* ---------------- 状态块 ---------------- */
.state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--cb-space-md);
  padding: var(--cb-space-xl) 0;
}

.state__text {
  font-size: var(--cb-font-body-md);
  line-height: var(--cb-lh-body-md);
  color: var(--cb-on-surface-variant);
  text-align: center;
}

.state--error .state__text {
  color: var(--cb-error);
}

.state__retry {
  height: 64rpx;
  margin: 0;
  padding: 0 40rpx;
  border: none;
  border-radius: 999rpx;
  background: var(--cb-primary);
  font-size: var(--cb-font-label-md);
  font-weight: 600;
  line-height: 64rpx;
  color: var(--cb-on-primary);
}

.state__retry::after {
  border: none;
}

/* ---------------- 结果 ---------------- */
.results {
  display: flex;
  flex-direction: column;
  gap: var(--cb-space-md);
}

.results__head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--cb-space-md);
}

.results__title-row {
  display: flex;
  align-items: center;
  gap: 10rpx;
  min-width: 0;
}

.results__title {
  font-size: var(--cb-font-headline-sm);
  line-height: var(--cb-lh-headline-sm);
  font-weight: 600;
  color: var(--cb-on-surface);
}

.results__count {
  flex-shrink: 0;
  padding: 2rpx 16rpx;
  border-radius: 999rpx;
  background: var(--cb-secondary-fixed);
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  font-weight: 600;
  color: var(--cb-on-secondary-fixed);
}

.results__elapsed {
  flex-shrink: 0;
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

/* ---------------- 转为筛选 ---------------- */
.filter-tip {
  display: flex;
  align-items: center;
  gap: 10rpx;
  padding: var(--cb-space-sm);
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container-low);
}

.filter-tip__icon {
  width: 28rpx;
  height: 28rpx;
}

.filter-tip__text {
  flex: 1;
  min-width: 0;
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
}

.filter-tip__action {
  flex-shrink: 0;
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  font-weight: 600;
  color: var(--cb-primary);
}

/* ---------------- 发局引导 ---------------- */
.create {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--cb-space-sm);
  margin-top: var(--cb-space-sm);
  padding: var(--cb-space-lg);
  border-radius: var(--cb-radius-lg);
  background: linear-gradient(
    135deg,
    var(--cb-surface-container),
    var(--cb-surface-container-high)
  );
}

.create__badge {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 92rpx;
  height: 92rpx;
  border-radius: 999rpx;
  box-shadow: 0 12rpx 38rpx -8rpx rgba(113, 42, 226, 0.25);
}

.create__icon {
  width: 44rpx;
  height: 44rpx;
}

.create__title {
  font-size: var(--cb-font-headline-sm);
  line-height: var(--cb-lh-headline-sm);
  font-weight: 600;
  color: var(--cb-on-surface);
}

.create__sub {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
  text-align: center;
}

.create__btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10rpx;
  width: 100%;
  height: 88rpx;
  margin: var(--cb-space-sm) 0 0;
  border: none;
  border-radius: 999rpx;
  background: var(--cb-surface-container-lowest);
  box-shadow: 0 4rpx 16rpx rgba(15, 23, 42, 0.08);
}

.create__btn::after {
  border: none;
}

.create__btn-text {
  font-size: var(--cb-font-label-lg);
  line-height: var(--cb-lh-label-lg);
  font-weight: 600;
  color: var(--cb-primary);
}
</style>
