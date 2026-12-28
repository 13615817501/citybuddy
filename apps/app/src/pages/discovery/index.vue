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
 * ⚠️ 输入框**默认留空** —— 偏好只在「按我的偏好」chip 的文本里（点它才填进去）。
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
 *
 * ⚠️ **「按我的偏好」chip 是账号偏好的唯一入口** ——
 * 输入框**默认留空**（不再预填），用户想用账号里存好的
 * 细分标签 + 常住区 ⇒ 点它**填进输入框**（不自动搜索）。
 * label 与 text 分开：label 是给人看的（「按我的偏好」），
 * text 才是填进输入框的内容。
 */
const quickChips = computed(() => {
  const district = store.profile?.district?.trim();
  const chips = [
    { label: "周六下午", text: "周六下午" },
    { label: district || "就近", text: district || "就近" },
    { label: "50元内", text: "50元内" },
    { label: "新手友好", text: "新手友好" },
  ];
  // ⚠️ **账号上什么都没有就不给这枚 chip** —— 空句填进去等于没填
  const preference = buildInitialQuery(store.profile);
  if (preference) {
    chips.unshift({ label: "按我的偏好", text: preference });
  }
  return chips;
});

onLoad(async () => {
  await refreshProfile();
  /**
   * ⚠️ **输入框默认留空 —— 不预填**。
   *
   * 以前这里会 `query.value = buildInitialQuery(store.profile)`（把账号上存的
   * 细分标签 + 常住区拼成一句塞进去），看着贴心的代价是：
   *   · 用户一进页面就看到一个**不是自己写的**查询 ⇒ 不知道它是啥、
   *     不知道删不删、也不确定它对不对；
   *   · 输入框有内容 ⇒ **placeholder 不显示** ⇒ 用户根本不知道这里能填什么；
   *   · 一眼看过去像「已经搜过了」⇒ 其实还没发过请求。
   * → 改为：**默认空 + 明确 placeholder**，
   *   想用账号里的偏好 ⇒ 点「按我的偏好」chip（见 `quickChips`）填进去。
   *
   * ⚠️ `refreshProfile()` 只**刷新账号资料**（给 chip 提供偏好），
   * **不碰 `query`** —— 服务端回显一旦覆盖用户刚输入的内容，
   * 用户就以为自己没点上（`0008a-1` 的 D10.1 踩过一次）。
   */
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

/** 追加快捷意图 —— **不覆盖**用户已输入的内容，且**不自动搜索**。 */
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

/** 「申请加入」/ 点卡片 → 进活动详情页（报名交互在那边）。 */
function onOpenActivity(item: DiscoveryItem) {
  uni.navigateTo({ url: `/pages/activity-detail/index?id=${item.id}` });
}

/**
 * 「让 AI 为你一键发起此局」→ **真的进发局页**（0008c-1 落地）。
 *
 * ⚠️ 之前这里弹的是「发局功能即将上线」—— 现在发局页存在了，
 * 再弹那句就是**一个死控件**（`0008b` 的「别留看起来能点、其实没反应的控件」）。
 *
 * ⚠️ **不预填任何字段** —— 设计稿说「AI 可秒级为您生成专属活动」，
 * 但契约里**没有「用这次搜索的意图生成活动」这个能力**
 * （`POST /activities/copywriting` 只是帮写文案，不是生成整场活动）。
 * → 跳到发局页，让用户自己填。
 */
function onCreateEvent() {
  uni.navigateTo({ url: "/pages/create/index" });
}

/** 底部导航里尚未上线的入口。 */
function onTabDisabled(label: string) {
  toast(`${label}功能即将上线`);
}

/**
 * 底部导航里已上线的入口。
 *
 * ⚠️ **广场与找局是平级的主页面** —— 用 `redirectTo` 把当前页换掉，
 * 页面栈保持扁平（反复切换不会把栈堆到小程序 10 层的上限）。
 * ⚠️ **「发起」与「我的」是子页面** —— 用 `navigateTo` 压栈，用户可返回。
 */
function onTabNavigate(key: string) {
  if (key === "plaza") {
    uni.redirectTo({ url: "/pages/plaza/index" });
    return;
  }
  if (key === "create") {
    uni.navigateTo({ url: "/pages/create/index" });
    return;
  }
  if (key === "profile") {
    uni.navigateTo({ url: "/pages/profile/index" });
  }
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
 * 去广场页（顶栏左侧的 home 按钮）—— 与广场页**平级**，用 `redirectTo` 换掉
 * 当前页，页面栈保持扁平（反复切换不会把栈堆到小程序 10 层的上限）。
 */
function onGoPlaza() {
  uni.redirectTo({ url: "/pages/plaza/index" });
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
      <!--
        左侧的 home 按钮 —— 设计稿 C03 有（指向 activity-plaza）。
        广场页落地后它**真的能跳**（不是死控件）。
      -->
      <view class="topbar__home" @click="onGoPlaza">
        <image
          class="ic topbar__home-icon"
          :src="iconUrl('home')"
          mode="aspectFit"
        />
      </view>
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

      <!--
        标题 —— 设计稿 C03 是一行「**紫色 FILL 的 auto_awesome 星** + 标题」，
        副标题带字间距（tracking-wide）。
      -->
      <view class="intro">
        <view class="intro__row">
          <image
            class="ic intro__icon"
            :src="iconUrl('autoAwesomeSecondary')"
            mode="aspectFit"
          />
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
              loading ? "正在理解意图…" : "自然语言意图理解中"
            }}</text>
          </view>
          <view class="composer__reset" @click="onReset">
            <image class="ic" :src="iconUrl('refresh')" mode="aspectFit" />
            <text class="composer__reset-text">重置</text>
          </view>
        </view>

        <!--
          ⚠️ **默认留空 + 明确 placeholder** ——
          有内容时 placeholder 不显示，所以这句话是用户**唯一**能看到的提示。
        -->
        <textarea
          v-model="query"
          class="composer__input"
          style="height: 132rpx"
          :maxlength="200"
          placeholder="说说你想找什么样的活动，例如「周末在浦东打羽毛球，预算 50 元以内」"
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
          <text class="quick__title">热门意图快捷填充（点一下填进输入框）</text>
        </view>
        <scroll-view class="quick__row" scroll-x :show-scrollbar="false">
          <view class="quick__row-inner">
            <view
              v-for="chip in quickChips"
              :key="chip.label"
              class="quick__chip cb-press"
              @click="onQuickChip(chip.text)"
            >
              <text class="quick__chip-text">{{ chip.label }}</text>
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
          @open="onOpenActivity"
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
          <image
            class="ic create__btn-icon"
            :src="iconUrl('autoAwesomeSecondary')"
            mode="aspectFit"
          />
          <text class="create__btn-text">让 AI 为你一键发起此局</text>
        </button>
      </view>
    </view>

    <!-- 底部导航（**固定在页面根级**） -->
    <AppTabbar
      current="discovery"
      @navigate="onTabNavigate"
      @disabled="onTabDisabled"
    />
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

/* 顶栏左侧的「去广场页」按钮（设计稿 C03 有） */
.topbar__home {
  position: absolute;
  left: var(--cb-space-lg);
  display: flex;
  align-items: center;
  justify-content: center;
  width: 64rpx;
  height: 64rpx;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.85);
  box-shadow: 0 2rpx 16rpx rgba(0, 0, 0, 0.04);
}

.topbar__home-icon {
  width: 34rpx;
  height: 34rpx;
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
/* 顶边照设计稿 C03：`main` 是 `pt-14`（56px，正好等于顶栏高度），
 * 标题再 `mt-3`（12px）→ 标题落在 68px。
 * 之前给 132rpx（69px）→ 标题落在 81px，**整页比设计稿低 13px**。 */
.content {
  position: relative;
  /* ⚠️ 必须显式给 `z-index: 0` 让 `.content` **自己成为一个层叠上下文** ——
   * 光斑要靠 `z-index: -1` 压到内容下面，而负 z-index 只在自己所属的层叠上下文里有效：
   * 没有这个上下文，光斑会一路沉到页面根节点的紫底**之下**，直接看不见。 */
  z-index: 0;
  padding: 108rpx var(--cb-space-lg)
    calc(env(safe-area-inset-bottom, 0px) + 180rpx);
  display: flex;
  flex-direction: column;
  gap: var(--cb-space-lg);
}

/* 环境光斑 —— 尺寸与位置**照设计稿 C03**。
 *
 * ⚠️ **之前的光斑太大、太靠中间** → 把标题区**和输入卡**都染紫了，
 * 而设计稿是「左上角一小片淡紫 + **输入卡是干净的白**」。
 * 设计稿的两个光斑：
 *   · 左上角 `w-44 h-44`（176px）、`-top-12 -left-10`（大部分在屏幕外）
 *   · 右侧   `w-48 h-48`（192px）、`top-24 -right-12`
 * 两者的**定位参照**是那个 `relative` 容器（顶边在主区起点 56px 处），
 * 这里换算成**视口坐标**（`.content` 的顶边就是视口顶）：
 *   · orb1：56 - 48 = 8px  → top 15rpx
 *   · orb2：56 + 96 = 152px → top 292rpx
 * ⚠️ **不要用 transform 移位** —— 绝对定位的负偏移会撑大文档的可滚动区域
 * （横向滚动条 + 右侧内容被截断，0008a-1 踩过）。
 */
/**
 * ⚠️ 光斑必须**压在内容下面**（`z-index: -1` + `.content` 的层叠上下文）。
 * 绝对定位的元素在 CSS 绘制顺序里排在普通流内容**之上** ——
 * 所以右侧那颗光斑（覆盖到输入卡右半边）原来是**画在输入卡上面的**：
 * 卡片右上角被染紫、「重置」按钮看不全。
 * 设计稿要的是「输入卡是干净的白」，光斑只在卡外的紫底上可见。
 */
.cb-glow {
  z-index: -1;
}

.glow--a {
  top: 15rpx;
  left: -77rpx;
  width: 338rpx;
  height: 338rpx;
  background: rgba(138, 76, 252, 0.15);
}

.glow--b {
  top: 292rpx;
  right: -92rpx;
  width: 369rpx;
  height: 369rpx;
  background: rgba(79, 70, 229, 0.15);
}

/* ---------------- 标题 ---------------- */
/**
 * ⚠️ 标题区**不加任何底色**（设计稿 C03 就是直接压在紫色光斑上）。
 * 2026-11-20 试过在紫底与文字之间加一层白色渐变带，改完比划稿更重，
 * 用户判「改回和设计稿一致」→ **别再往这里加背景**。
 */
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
  /* 设计稿 C03 的标题带 `tracking-tight` = Tailwind 的 -0.025em（实测 -0.5px / 20px） */
  letter-spacing: -0.025em;
  color: var(--cb-on-surface);
}

/* 标题前的紫色 FILL 星（设计稿 C03） */
/**
 * 设计稿这颗星是 `text-[20px]` 的字体字形，**墨迹基本占满整行高**；
 * 我们的 SVG 路径只占 viewBox 的 ~73%（星在 24 的框里自带留白），
 * 所以盒子按 20px 画（38/40rpx）会**明显比设计稿小一圈**。
 * → 盒子放大到 52rpx，让**看到的星** ≈ 20px，与设计稿观感对齐。
 */
.intro__icon {
  width: 52rpx;
  height: 52rpx;
}

.intro__sub {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  /* 实测设计稿：副标题是**半粗**（600），字间距 tracking-wide = 0.025em。
     之前写成 400 + 0.06em → 又细又散，跟设计稿不是一个观感。 */
  font-weight: 600;
  letter-spacing: 0.025em;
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
 *
 * ⚠️ **高度照设计稿 C03**：textarea 是 `rows="3"` + `body-md`(14px) +
 * `leading-relaxed` → 3 × 22.75px ≈ 68px ≈ **132rpx**。
 * 之前是 160rpx → 比设计稿高出一截。
 */
.composer__input {
  width: 100%;
  height: 132rpx;
  min-height: 132rpx;
  font-size: var(--cb-font-body-md);
  /* ⚠️ 设计稿的 textarea 是 `leading-relaxed` = **1.625**（实测 22.75px），
     我们用的是 body-md 的常规行高（19.76px）→ 三行字挤在一起。 */
  line-height: 1.625;
  color: var(--cb-on-surface);
  background: transparent;
}

.composer__foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  /* 设计稿的底部行带 `pt-1` */
  padding-top: 4rpx;
}

/* 尺寸照设计稿 C03：`px-5 py-2.5` + `label-md`（12px）
 * → 高 ≈ 10+10+16 = 36px ≈ 69rpx。
 * ⚠️ 之前是 84rpx + label-lg（14px）→ 比设计稿**大了一圈**。 */
.cta {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12rpx;
  height: 69rpx;
  margin: 0;
  padding: 0 38rpx;
  border: none;
  border-radius: 999rpx;
  box-shadow: 0 16rpx 30rpx -6rpx rgba(53, 37, 205, 0.2);
}

.cta::after {
  border: none;
}

.cta__icon {
  width: 34rpx;
  height: 34rpx;
}

.cta__text {
  font-size: var(--cb-font-label-md);
  line-height: var(--cb-lh-label-md);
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
  /* 设计稿按钮是 `gap-2` = 8px */
  gap: var(--cb-space-sm);
  width: 100%;
  height: 88rpx;
  margin: var(--cb-space-sm) 0 0;
  border: none;
  border-radius: 999rpx;
  background: var(--cb-surface-container-lowest);
  box-shadow: 0 4rpx 16rpx rgba(15, 23, 42, 0.08);
}

/**
 * 「让 AI 为你一键发起此局」前面的**星**（紫色实心四角星）。
 * 设计稿写的是 `text-secondary`（#712ae2）+ `text-[20px]` + FILL，
 * 字形与本页标题前那颗星是同一个 → **复用 `autoAwesomeSecondary`**。
 * ⚠️ 不是魔杖（`magicButton` 那个字形在这儿对不上观感）。
 * ⚠️ 设计稿 HTML 里星前面那串 `✨` 是 Material 字体渲染不出来时的临时占位，
 * 我们不用 emoji（图标一律走 `constants/icons.ts` 里的文件）。
 * ⚠️ 盒子同 `.intro__icon`：**52rpx**（不是 20px 直译的 38rpx），理由见那里。
 */
.create__btn-icon {
  width: 52rpx;
  height: 52rpx;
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
