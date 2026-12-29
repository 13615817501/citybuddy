<script setup lang="ts">
/**
 * C 端活动广场页（设计稿 C02）。
 *
 * ⚠️ **只显示后端给的数据** —— 设计稿是**视觉稿不是数据稿**：
 * 它画了「距离 1.2km」「配速 6:30」「近 1h 匹配成功 142 局」，
 * 而契约里**没有距离、没有配速、没有匹配统计**（逐条处置见 design.md D2.2）。
 * → 一律**不显示**，不靠改契约补。
 *
 * ⚠️ **展示区域，不展示距离**（design.md D3）：
 * 区域取自 `city` / `district` / `address`；**不用经纬度算距离** ——
 * 契约里没有距离字段，前端算出来的是前端自己编的。
 */
import { computed, ref } from "vue";
import { onLoad, onReachBottom } from "@dcloudio/uni-app";
import type {
  ActivityDto,
  AdministrativeDivisionDto,
} from "@citybuddy/api-client";
import { discoveryApi } from "@/api/discovery";
import { geoApi } from "@/api/geo";
import { isUnauthorized } from "@/api/client";
import { useUserStore } from "@/stores/user";
import { iconUrl } from "@/constants/icons";
import { ACTIVITY_CATEGORY_OPTIONS } from "@/constants/activity-categories";
import { deriveResultState } from "@/utils/discovery-view";
import { isListableActivity } from "@/utils/activity-view";
import PlazaCard from "@/components/plaza-card.vue";
import AppTabbar from "@/components/app-tabbar.vue";

const store = useUserStore();

/** 一页拉多少条。 */
const PAGE_SIZE = 10;

/** 当前选中的类目；`undefined` = 全部。 */
const category = ref<string | undefined>(undefined);

/**
 * 当前选中的城市（中文名，`GET /activities?city=` 按它过滤）；
 * `undefined` = 不按城市筛（看全部）。
 *
 * ⚠️ **默认值 = 用户常住城市**（0012）：
 * 广场原先**不按城市过滤**，单城时看不出问题；多城之后，
 * 杭州用户会在广场里看到上海的局 —— 而**点进去报名不了**
 * （结构过滤的城市维度是必选的）。默认筛到自己的城市才不会断裂。
 * 常住城市不在受支持列表里 ⇒ **不预设筛选**（看全部）。
 */
const city = ref<string | undefined>(undefined);

/** 平台支持的城市列表 —— **来自 `GET /geo/districts`**，前端不硬编码。 */
const cities = ref<AdministrativeDivisionDto[]>([]);
/** 当前页码（从 1 开始）。 */
const page = ref(1);
/** 服务端给的总数。 */
const total = ref(0);
/** 已经拿到的活动（分页累加）。 */
const items = ref<ActivityDto[]>([]);

const loading = ref(false);
/** 正在加载「下一页」（与首次加载分开，两者的提示不一样）。 */
const loadingMore = ref(false);
const failed = ref(false);
const errorText = ref("");

/**
 * 页面状态 —— **失败与空严格分开**（`0008a-1` 的 D8 立过的规矩）：
 * 把请求失败显示成「没有活动」是骗用户。
 */
const state = computed(() =>
  deriveResultState({
    searched: true,
    loading: loading.value,
    failed: failed.value,
    itemCount: items.value.length,
  }),
);

/** 还有没有更多。 */
const hasMore = computed(() => items.value.length < total.value);

/** 展示用的类目胶囊（「全部」+ 契约的 7 个类目）。 */
const filters = computed(() => [
  { value: undefined as string | undefined, label: "全部" },
  ...ACTIVITY_CATEGORY_OPTIONS.map((option) => ({
    value: option.value as string | undefined,
    label: option.label,
  })),
]);

/**
 * 列表所在的城市（设计稿右上那个「杭州 · 实时」徽章）。
 *
 * ⚠️ **优先显示筛选值**（0012）：原先是「从列表第一条里取」，
 * 加了城市筛选之后那会变成**回显错城的名字** ——
 * 用户筛了杭州，徽章却显示上海（列表第一条恰好是上海的）就荒谬了。
 */
const cityText = computed(() => {
  if (city.value) return city.value;
  const fromList = items.value.find((item) => item.city)?.city;
  return fromList || store.profile?.city || "";
});

/** 城市筛选胶囊（「全部城市」+ 接口给的城市）。 */
const cityFilters = computed(() => [
  { value: undefined as string | undefined, label: "全部城市" },
  ...cities.value.map((c) => ({
    value: c.name as string | undefined,
    label: c.name,
  })),
]);

/**
 * 横幅指向的那个**官方活动**（列表里第一个 `isOfficial` 的）。
 *
 * ⚠️ 官方种子活动是 PRD 冷启动兜底的一部分（「优先推荐官方认证种子活动」），
 * 所以广场页给它一个**能点进去的入口** —— 设计稿那个箭头就是这个意思。
 */
const officialActivity = computed(
  () => items.value.find((item) => item.isOfficial) ?? null,
);

onLoad(() => {
  void initCitiesThenLoad();
});

/**
 * 先取平台支持的城市，再拉活动。
 *
 * ⚠️ **顺序有讲究**：默认城市筛选值依赖区划列表（要知道常住城市受不受支持），
 * 所以**先取城市、后拉活动** —— 否则第一屏会先按「全部」拉一次、
 * 再按常住城市拉一次（多一次请求，且第一屏闪一下别的城的局）。
 *
 * ⚠️ **区划拉不到不是致命错误**：城市筛选留空（看全部），活动照常拉 ——
 * 与发局页同一个口径（区划是增强，不是前提）。
 */
async function initCitiesThenLoad() {
  try {
    const divisions = await geoApi.listDistricts();
    cities.value = divisions.filter((d) => !d.cityCode);
    // 默认筛到用户常住城市；不在受支持列表里 ⇒ 不预设（看全部）
    const homeCityCode = store.profile?.cityCode;
    const homeCity = homeCityCode
      ? cities.value.find((c) => c.code === homeCityCode)
      : undefined;
    if (homeCity) city.value = homeCity.name;
  } catch {
    cities.value = [];
  }
  void load(true);
}

/**
 * 拉一页活动。
 *
 * @param reset true = 重新开始（换类目 / 首次加载）；false = 追加下一页
 */
async function load(reset: boolean) {
  if (reset) {
    page.value = 1;
  } else if (loading.value || loadingMore.value) {
    return;
  }
  if (reset) {
    loading.value = true;
  } else {
    loadingMore.value = true;
  }
  failed.value = false;
  errorText.value = "";

  try {
    const res = await discoveryApi.listActivities({
      // ⚠️ **空值会被 `activityFilterParams` 剔掉** —— 「全部」时不传 `category` / `city`。
      category: category.value,
      // ⚠️ **按中文名过滤**（`GET /activities?city=` 的既有语义）——
      // 传的是字典里的标准城市名（「杭州」），与库里 `activities.city` 对得上。
      city: city.value,
      page: page.value,
      pageSize: PAGE_SIZE,
    });
    const fetched = res.items ?? [];
    /**
     * ⚠️ **前端再过滤一遍**（`status ∈ {open, full}` 且还没结束）——
     * 后端已经过滤了，这层是**有意的冗余**：「已下架活动不显示」是本模块的
     * **验收信号**，值得有一道在前端看得见、测得到的守卫（design.md D4.3）。
     */
    const visible = fetched.filter((item) => isListableActivity(item));
    items.value = reset ? visible : [...items.value, ...visible];
    total.value = res.total ?? items.value.length;
    page.value += 1;
  } catch (error) {
    if (isUnauthorized(error)) {
      store.clear();
      toast("登录已过期，请重新登录");
      setTimeout(() => uni.redirectTo({ url: "/pages/auth/index" }), 800);
      return;
    }
    if (reset) {
      items.value = [];
    }
    failed.value = true;
    errorText.value =
      error instanceof Error && error.message
        ? error.message
        : "加载失败，请稍后重试";
  } finally {
    loading.value = false;
    loadingMore.value = false;
  }
}

/** 换类目 → 从头再拉一遍。 */
function onFilter(value: string | undefined) {
  if (category.value === value) return;
  category.value = value;
  void load(true);
}

/** 换城市 → 从头再拉一遍（0012）。 */
function onCityFilter(value: string | undefined) {
  if (city.value === value) return;
  city.value = value;
  void load(true);
}

/** 上拉到底 → 加载下一页。 */
onReachBottom(() => {
  if (!hasMore.value) return;
  void load(false);
});

/** 点卡片 → 进详情页。 */
function onOpenActivity(item: ActivityDto) {
  uni.navigateTo({ url: `/pages/activity-detail/index?id=${item.id}` });
}

/**
 * 搜索胶囊 / Agent 卡的「立即寻局」→ 跳到**真正能用的**找局页。
 *
 * ⚠️ 设计稿 C02 顶栏那个「自然语言搜索胶囊 + AI Agent 卡」是**找局页的入口**，
 * 而找局页**已经做好了**（`0008a-2`）—— 在广场页再做一遍就是
 * 「同一个能力两个实现」，而且广场页那个是**死的**（不接 AI）。
 * → 这里只做跳转。
 */
function onGoDiscovery() {
  // ⚠️ 用 `redirectTo` 不用 `navigateTo` —— 广场与找局是**平级的主页面**，
  // 换掉当前页能把页面栈压平（反复切换不会把栈堆到 10 层）。
  uni.redirectTo({ url: "/pages/discovery/index" });
}

/**
 * 官方活动横幅。
 *
 * ⚠️ 设计稿那行写的是「官方认证新手破冰局」—— 那是**一个具体的活动**，
 * 而契约里的 `isOfficial` 是**活动级标记**（哪个活动是官方的，由 B 端发）。
 * → 横幅做成**指向当前列表里的官方活动**的引导。
 */
function onOfficialBanner() {
  const official = officialActivity.value;
  if (!official) {
    toast("这一页还没有官方活动，往下翻翻看");
    return;
  }
  // ⚠️ 箭头 = 「可进入」→ **真的跳到那个活动的详情页**，不是只弹一句提示
  uni.navigateTo({
    url: `/pages/activity-detail/index?id=${official.id}`,
  });
}

/**
 * ⚠️ **排序说明只读**（原「智能排序」按钮已撤）。
 *
 * 契约里**没有排序参数** —— `GET /activities` 写死按 `scheduledAt` 升序，
 * 前端拿不到也传不了排序依据。
 * ⇒ 以前那个「智能排序」按钮点了只弹「智能排序即将上线」，
 *   是个**看起来能点、其实没反应的控件**（`0008b` 的红线）。
 * → 改成**只读文字**「按开始时间排序」：告诉用户当前顺序，但不假装能改。
 *   真排序 ⇒ 另开 change（先给契约加排序参数）。
 */

/** 顶栏左侧：回到顶部（列表很长时有用）。 */
function onScrollTop() {
  uni.pageScrollTo({ scrollTop: 0, duration: 200 });
}

/** 底部导航里尚未上线的入口。 */
function onTabDisabled(label: string) {
  toast(`${label}功能即将上线`);
}

/**
 * 底部导航里已上线的入口。
 *
 * ⚠️ **「发起」→ 发局页（0008c-1 落地），「我的」→ 个人中心页（0008c-2 落地）** ——
 * 两者都是子页面，用 `navigateTo` 压栈。
 * ⚠️ **广场与找局是平级的主页面** —— 用 `redirectTo` 把当前页换掉。
 */
function onTabNavigate(key: string) {
  if (key === "discovery") {
    onGoDiscovery();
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

function toast(title: string) {
  uni.showToast({ title, icon: "none", mask: false });
}
</script>

<template>
  <view class="page">
    <!-- 顶栏（固定） -->
    <view class="topbar">
      <!--
        左侧的 home 图标 = **回到顶部**（列表很长时有用）。
        ⚠️ 之前它**点了没反应** —— 广场页自己就是首页，一个「回首页」的按钮
        在这里没有意义（又是死控件）。→ 给它一个真实的行为。
      -->
      <view class="topbar__home" @click="onScrollTop">
        <image
          class="ic topbar__home-icon"
          :src="iconUrl('home')"
          mode="aspectFit"
        />
      </view>
      <!--
        ⚠️ 标题用「**广场**」，不照设计稿的「首页」——
        底部导航第一项叫「广场」，标题却叫「首页」→ 同一个东西两个名字。
        标题跟导航项**保持一致**。
      -->
      <text class="topbar__title">广场</text>
    </view>

    <!-- 内容用**页面原生滚动**（底部导航是 fixed，不能放进 scroll-view） -->
    <view class="content">
      <!--
        ⚠️ **设计稿 C02 顶部那个「一句话找搭子」搜索胶囊，本期整块去掉**：
          ① 它在设计稿里是「自然语言 + **语音**」的输入入口（右侧带麦克风），
             而**语音输入本期不做**（`0008a-2` 已定：MVP 不做语音）；
          ② 剩下的那行 placeholder **长得像个输入框，点了却只是跳转**到找局页
             —— **假输入框比没有更误导**；
          ③ 下面紧挨着的 **Agent 卡**（「立即寻局」按钮）就是同一个功能的入口
             → 留着两个是重复。
        → 真要找搭子，从 Agent 卡进找局页。
      -->

      <!-- ① AI 智能寻局 Agent 卡（设计稿 C02） -->
      <view class="agent">
        <view class="agent__head">
          <view class="agent__badge">
            <image
              class="ic agent__badge-icon"
              :src="iconUrl('autoAwesomeTertiary')"
              mode="aspectFit"
            />
            <text class="agent__badge-text">CITYBUDDY AGENT 3.0</text>
          </view>
          <view class="agent__live">
            <text class="agent__live-text">高频实时推荐</text>
          </view>
        </view>
        <view class="agent__title-row">
          <!--
            设计稿这里是文本里的 **✨**（emoji）——
            我们的规范是「不用 emoji」→ 用 **auto_awesome** 的白色四角星
            （**和 ✨ 是同一个字形**），视觉等价、不引入彩色噪点。
          -->
          <image
            class="ic agent__title-icon"
            :src="iconUrl('autoAwesomeWhite')"
            mode="aspectFit"
          />
          <text class="agent__title">AI 智能寻局 Agent</text>
        </view>
        <text class="agent__sub">说出你的周末想法，秒配高契合同城局</text>
        <view class="agent__foot">
          <!--
            ⚠️ 设计稿这里写的是「近1h匹配成功 **142** 局」——
            契约里**没有匹配统计**（`total` 是广场总数，不是「近 1h 匹配成功数」）
            → 换成**真实可得的**数字：当前有多少个活动在招人。
          -->
          <text class="agent__stat">当前有 {{ total }} 个活动在招人</text>
          <view class="agent__cta cb-press" @click="onGoDiscovery">
            <text class="agent__cta-text">立即寻局</text>
            <image
              class="ic agent__cta-icon"
              :src="iconUrl('arrowForward')"
              mode="aspectFit"
            />
          </view>
        </view>
      </view>

      <!--
        ③ 城市筛选（0012）—— **平台支持多城市后必须有**：
        广场原先不按城市过滤，杭州用户会看到上海的局，而**点进去报名不了**
        （结构过滤的城市维度是必选的）。默认筛到用户常住城市。
        ⚠️ 城市列表来自 `GET /geo/districts`，**前端不硬编码城市名**。
      -->
      <scroll-view
        v-if="cities.length > 1"
        class="filters"
        scroll-x
        :show-scrollbar="false"
      >
        <view class="filters__row">
          <view
            v-for="filter in cityFilters"
            :key="`city-${filter.label}`"
            class="cb-chip"
            :class="{ 'cb-chip--active': city === filter.value }"
            @click="onCityFilter(filter.value)"
          >
            <text>{{ filter.label }}</text>
          </view>
        </view>
      </scroll-view>

      <!--
        ④ 类目筛选（**契约的 7 个类目**）
        ⚠️ **这一行换行，不横向滚动**：
        契约有 7 个类目，加上「全部」一共 8 个胶囊 —— 390 宽的屏**一行放不下**
        （实测：横向滚动时「学习」「其他」落在首屏之外，
        截图里只看得到前 6 个 ⇒ 看起来像「平台没有这两个类目」）。
        ⇒ 改成**自动换行**（两行放完），**每个类目都看得见、也点得到**。
        城市那一行仍是横向滚动（只有「全部城市 / 上海 / 杭州」三个，一行放得下）。
      -->
      <view class="filters filters--wrap">
        <view class="filters__row">
          <view
            v-for="filter in filters"
            :key="filter.label"
            class="cb-chip"
            :class="{ 'cb-chip--active': category === filter.value }"
            @click="onFilter(filter.value)"
          >
            <text>{{ filter.label }}</text>
          </view>
        </view>
      </view>

      <!--
        ④ 官方活动横幅 —— **点进去就是那个官方活动的详情页**（箭头 = 可进入）。
        ⚠️ 标题取**列表里第一个官方活动的真实名字**（`isOfficial`）——
        设计稿写的是「官方认证新手破冰局」（那是它自己那条种子活动），
        我们照抄会跟实际跳到的活动对不上。
      -->
      <view class="banner cb-press" @click="onOfficialBanner">
        <view class="banner__badge">
          <image
            class="ic banner__badge-icon"
            :src="iconUrl('shieldLight')"
            mode="aspectFit"
          />
        </view>
        <view class="banner__body">
          <view class="banner__title-row">
            <text class="banner__title">{{
              officialActivity?.title ?? "官方活动"
            }}</text>
            <view class="banner__tag">
              <!--
                ⚠️ **文案必须有真实机制支撑**（与之前「官方认证」是同一类问题）：
                「安全保真」没有对应机制 —— 平台只做信息撮合，
                **不提供线下履约保障**（没有担保、没有托管、没有赔付）。
                ⇒ 这里只说**系统里真实存在**的东西：
                `isOfficial`（这条活动是平台官方发布的）。
              -->
              <text class="banner__tag-text">官方发布</text>
            </view>
          </view>
          <!--
            ⚠️ **副文案逐句都要有字段支撑**：
            · 「官方团长发布」⇒ `users.is_official_host`（B 端只有登记过的官方身份能发官方局）；
            · 「高信用门槛」⇒ 官方身份统一信用分 96，冷启动排序「官方优先 → 其次信用分降序」；
            · 「内容合规检测」⇒ 官方活动走**与 C 端发局同一条** `ActivityService.create`
              （含文本合规检测与封面图合规检测）—— 不是另开的绿色通道。
            ⚠️ **别写「严格实名」**（`users` 表只有 phone / phone_hash / credit_score /
            is_official_host，**没有实名认证流程**，手机号 ≠ 实名），
            也别写「履约保障」（平台只做撮合）。
          -->
          <text class="banner__sub"
            >官方团长发布 · 高信用门槛 · 内容合规检测</text
          >
        </view>
        <image
          class="ic banner__chevron"
          :src="iconUrl('chevronRight')"
          mode="aspectFit"
        />
      </view>

      <!-- ⑤ 探索同城局 -->
      <view class="section">
        <view class="section__title-row">
          <text class="section__title">探索同城局</text>
          <view v-if="cityText" class="section__city">
            <text class="section__city-text">{{ cityText }} · 实时</text>
          </view>
          <!--
            ⚠️ **只读文字，不是控件** ——
            契约里没有排序参数（后端写死 `scheduledAt` 升序），
            这里只告诉用户当前顺序，不假装能改。
          -->
          <view class="section__sort">
            <text class="section__sort-text">按开始时间排序</text>
          </view>
        </view>

        <!-- 状态：加载中 / 失败 / 空 / 成功 -->
        <view v-if="state === 'loading'" class="state">
          <text class="state__text">正在加载活动…</text>
        </view>

        <view v-else-if="state === 'error'" class="state state--error">
          <text class="state__text">{{
            errorText || "加载失败，请稍后重试"
          }}</text>
          <button class="state__retry" @click="load(true)">重试</button>
        </view>

        <view v-else-if="state === 'empty'" class="state">
          <text class="state__text">当前没有可浏览的活动</text>
          <text class="state__hint"
            >换个类目看看，或者去 AI 找局说说你想参加什么</text
          >
        </view>

        <view v-else class="results">
          <PlazaCard
            v-for="item in items"
            :key="item.id"
            :item="item"
            @open="onOpenActivity"
          />
          <!--
            ⚠️ **这里不写「上拉加载更多 / 没有更多了」** ——
            用户 2026-11-19 验收时明确去掉：列表滑到底**自动加载**，
            一句提示都不给（"体验更好"）。
            → 加载状态由**底部导航上方的一个小转圈**表示（见下）。
          -->
          <view v-if="loadingMore" class="loadmore">
            <view class="loadmore__spinner" />
          </view>
        </view>
      </view>

      <!-- ⑥ 底部脚注 -->
      <text class="footnote"
        >平台活动遵循绿色履约准则 · 线下均属自主AA协商</text
      >
    </view>

    <!-- 底部导航（**固定在页面根级**） -->
    <AppTabbar
      current="plaza"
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

/* 顶栏左侧的「返回首页」 */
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

/* ---------------- 内容 ---------------- */
.content {
  position: relative;
  padding: 132rpx var(--cb-space-lg)
    calc(env(safe-area-inset-bottom, 0px) + 180rpx);
  display: flex;
  flex-direction: column;
  gap: var(--cb-space-lg);
}

/* ---------------- ② Agent 卡 ---------------- */
.agent {
  position: relative;
  overflow: hidden;
  border-radius: var(--cb-radius-lg);
  padding: var(--cb-space-md);
  background-image: linear-gradient(
    135deg,
    var(--cb-primary-container) 0%,
    var(--cb-primary) 45%,
    var(--cb-secondary) 100%
  );
  box-shadow: 0 12rpx 32rpx -4rpx rgba(79, 70, 229, 0.28);
  display: flex;
  flex-direction: column;
  gap: 6rpx;
}

.agent__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--cb-space-sm);
}

.agent__badge {
  display: flex;
  align-items: center;
  gap: 6rpx;
  padding: 4rpx 16rpx;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.2);
}

.agent__badge-icon {
  width: 24rpx;
  height: 24rpx;
}

.agent__badge-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--cb-tertiary-fixed);
}

.agent__live {
  padding: 4rpx 16rpx;
  border-radius: 999rpx;
  background: rgba(0, 83, 56, 0.55);
}

.agent__live-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  font-weight: 600;
  color: var(--cb-tertiary-fixed);
}

.agent__title-row {
  display: flex;
  align-items: center;
  gap: 10rpx;
  margin-top: 6rpx;
}

.agent__title-icon {
  width: 34rpx;
  height: 34rpx;
}

.agent__title {
  font-size: var(--cb-font-headline-md);
  line-height: var(--cb-lh-headline-md);
  font-weight: 700;
  color: var(--cb-on-primary);
}

.agent__sub {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: rgba(255, 255, 255, 0.86);
}

.agent__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--cb-space-md);
  margin-top: var(--cb-space-md);
  padding-top: var(--cb-space-sm);
}

.agent__stat {
  flex: 1;
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: rgba(255, 255, 255, 0.9);
}

.agent__cta {
  display: flex;
  align-items: center;
  gap: 6rpx;
  padding: 12rpx 26rpx;
  border-radius: 999rpx;
  background: var(--cb-surface-container-lowest);
  box-shadow: 0 4rpx 12rpx rgba(0, 0, 0, 0.12);
}

.agent__cta-text {
  font-size: var(--cb-font-label-md);
  line-height: var(--cb-lh-label-md);
  font-weight: 700;
  color: var(--cb-primary);
}

.agent__cta-icon {
  width: 26rpx;
  height: 26rpx;
}

/* ---------------- ③ 类目筛选 ---------------- */
.filters {
  width: 100%;
  white-space: nowrap;
}

.filters__row {
  display: flex;
  align-items: center;
  gap: var(--cb-space-sm);
  padding: 4rpx 0;
  width: max-content;
}

/*
 * 类目那一行：**换行**（不是横向滚动）。
 *
 * ⚠️ **为什么改**：8 个胶囊（全部 + 契约的 7 个类目）在 390 宽的屏里
 * 一行放不下 ⇒ 横向滚动时「学习」「其他」在首屏之外，
 * 截图里只看得到前 6 个 ⇒ **看起来像平台没有这两个类目**。
 * ⇒ 换行后两行放完，每个类目都**看得见、点得到**。
 *
 * ⚠️ 城市那一行**仍然是横向滚动**（只有 3 个，一行放得下，不改）。
 */
.filters--wrap {
  white-space: normal;
}

.filters--wrap .filters__row {
  flex-wrap: wrap;
  width: 100%;
}

/* ---------------- ④ 官方横幅 ---------------- */
.banner {
  display: flex;
  align-items: center;
  gap: var(--cb-space-md);
  padding: var(--cb-space-sm);
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container-low);
}

.banner__badge {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 72rpx;
  height: 72rpx;
  border-radius: 999rpx;
  background: var(--cb-tertiary-container);
  flex-shrink: 0;
}

.banner__badge-icon {
  width: 36rpx;
  height: 36rpx;
}

.banner__body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2rpx;
}

.banner__title-row {
  display: flex;
  align-items: center;
  gap: var(--cb-space-sm);
}

.banner__title {
  font-size: var(--cb-font-label-md);
  line-height: var(--cb-lh-label-md);
  font-weight: 600;
  color: var(--cb-on-surface);
}

.banner__tag {
  padding: 2rpx 10rpx;
  border-radius: 6rpx;
  background: var(--cb-surface-container-highest);
}

.banner__tag-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  font-weight: 700;
  color: var(--cb-tertiary-container);
}

.banner__sub {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
}

.banner__chevron {
  width: 32rpx;
  height: 32rpx;
  flex-shrink: 0;
}

/* ---------------- ⑤ 探索同城局 ---------------- */
.section {
  display: flex;
  flex-direction: column;
  gap: var(--cb-space-md);
}

.section__title-row {
  display: flex;
  align-items: center;
  gap: var(--cb-space-sm);
}

.section__title {
  font-size: var(--cb-font-headline-sm);
  line-height: var(--cb-lh-headline-sm);
  font-weight: 700;
  color: var(--cb-on-surface);
}

.section__city {
  padding: 4rpx 16rpx;
  border-radius: 999rpx;
  background: var(--cb-primary-fixed);
}

.section__city-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  font-weight: 600;
  color: var(--cb-primary);
}

/* ⚠️ **只读的排序说明** —— 不是按钮（没有可点击样式、没有图标） */
.section__sort {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 4rpx;
}

.section__sort-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

.results {
  display: flex;
  flex-direction: column;
  gap: var(--cb-space-lg);
}

/* 加载更多时的小转圈（**不给文字**，用户 2026-11-19 验收时明确去掉） */
.loadmore {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--cb-space-md) 0;
}

.loadmore__spinner {
  width: 36rpx;
  height: 36rpx;
  border-radius: 999rpx;
  border: 4rpx solid var(--cb-surface-container-highest);
  border-top-color: var(--cb-primary);
  animation: cb-spin 0.9s linear infinite;
}

@keyframes cb-spin {
  to {
    transform: rotate(360deg);
  }
}

/* ---------------- 状态 ---------------- */
.state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--cb-space-sm);
  padding: 92rpx var(--cb-space-lg);
}

.state__text {
  font-size: var(--cb-font-body-md);
  line-height: var(--cb-lh-body-md);
  color: var(--cb-on-surface-variant);
  text-align: center;
}

.state__hint {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-outline);
  text-align: center;
}

.state--error .state__text {
  color: var(--cb-error);
}

.state__retry {
  margin-top: var(--cb-space-sm);
  height: 64rpx;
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

/* ---------------- ⑥ 脚注 ---------------- */
.footnote {
  text-align: center;
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}
</style>
