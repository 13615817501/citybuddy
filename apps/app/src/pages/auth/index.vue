<script setup lang="ts">
/**
 * C 端授权登录与偏好设置（设计稿 C01）。
 *
 * 三条不可妥协的线：
 *   ① **视觉严格还原设计稿** —— 蓝紫渐变、大圆角、玻璃拟态（见 `styles/tokens.scss`）；
 *   ② **区划列表真的走接口** —— `GET /geo/districts`，前端不写死任何区名；
 *   ③ **偏好映射真的走 shared** —— `C01_PREFERENCE_TAG_MAP` 是唯一事实源。
 */
import { computed, ref } from "vue";
import { onShow } from "@dcloudio/uni-app";
import type { AdministrativeDivisionDto } from "@citybuddy/api-client";
import type {
  PreferenceSubTag,
  UpdatePreferencesRequest,
  WechatLoginRequest,
} from "@citybuddy/shared";
import { ApiError, isUnauthorized } from "@/api/client";
import { authApi } from "@/api/auth";
import { geoApi } from "@/api/geo";
import { userApi } from "@/api/user";
import {
  buildPreferenceGroups,
  resolveSelectedSubTags,
  toPreferenceTags,
} from "@/constants/preference-groups";
import { iconUrl } from "@/constants/icons";
import { useUserStore } from "@/stores/user";
import {
  devAuthCode,
  getWechatAuthCode,
  isProduction,
} from "@/utils/auth-code";
import DistrictPicker from "@/components/district-picker.vue";
import DistrictSheet from "@/components/district-sheet.vue";

const store = useUserStore();

const groups = buildPreferenceGroups();
const selected = ref<PreferenceSubTag[]>([]);
const divisions = ref<AdministrativeDivisionDto[]>([]);
const districtCode = ref<string | null>(null);
const agreed = ref(true);
const busy = ref(false);
const errorText = ref("");
const loadingDistricts = ref(true);
const districtsFailed = ref(false);
/** 常住区弹层是否展开（弹层挂在页面根级，见 `DistrictSheet` 的注释）。 */
const sheetVisible = ref(false);

const isLoggedIn = computed(() => Boolean(store.token));
const selectedCount = computed(() => selected.value.length);

/**
 * 页面栈里不止这一页 → 顶栏显示**返回箭头**。
 *
 * ⚠️ 偏好设置页现在是**从找局页的「设置」按钮进来的**（不再是应用入口），
 * 没有返回箭头就进去出不来了。
 * 而未登录时它仍是入口页（页面栈只有它）→ 不显示返回箭头。
 */
const canGoBack = ref(false);

function onBack() {
  uni.navigateBack();
}

onShow(async () => {
  canGoBack.value = getCurrentPages().length > 1;
  // ⚠️ **未登录不拉区划** —— 未登录时「常住区域」整块都不显示（`v-if="isLoggedIn"`），
  // 拉了也用不上。
  if (!store.token) {
    loadingDistricts.value = false;
    return;
  }
  await loadDistricts();
  await refreshProfile();
});

/** 区划列表 —— 真接口。列表加载失败时按规格禁用常住区提交。 */
async function loadDistricts() {
  loadingDistricts.value = true;
  districtsFailed.value = false;
  try {
    divisions.value = await geoApi.listDistricts();
  } catch {
    districtsFailed.value = true;
    errorText.value = "常住区域列表加载失败，请检查网络后重试";
  } finally {
    loadingDistricts.value = false;
  }
}

/** 读回已保存的偏好与常住区 —— 已登录时把界面填成账号上的真实值。 */
async function refreshProfile() {
  // ⚠️ **登录后要补拉区划** —— 未登录时页面不拉（那时没有「常住区域」这一块），
  // 登录成功后才有区划可选。
  if (divisions.value.length === 0) await loadDistricts();
  try {
    const me = await userApi.me();
    // ⚠️ `GET /users/me` 返回的 `MeProfileDto` 比登录响应的 `UserProfileDto`
    // 少 `status` / `roles` 两个字段（那是登录时才给的），所以**逐字段合并**，
    // 不能直接把 me 塞进 store —— 那会丢掉账号状态。
    const profile = store.profile;
    if (profile) {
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
    }
    /**
     * ⚠️ **回显优先用细分标签**（`preferenceSubTags`）——
     * 契约里的 `preferenceTags` 只是**类目**（8 个），而界面勾的是**细分标签**（13 个），
     * 且**一个类目对应多个细分标签**（`sports` → 羽毛球搭子 / 网球双打 / 夜跑小队 / 极限飞盘）。
     * 用类目反推会把「我只选了羽毛球搭子」摊成四个都选中。
     *
     * 只有 `preferenceSubTags` 为空时（老数据 / 冷启动）才按类目兜底摊开。
     */
    if (selected.value.length === 0) {
      selected.value = resolveSelectedSubTags(me);
    }
    /**
     * ⚠️ **同理：用户已经选过常住区，就别用服务端的值覆盖它** ——
     * 这是一次**真实的竞态**：`refreshProfile()` 是登录后异步跑的，
     * 用户在这期间选好了常住区，它一落地就把用户的选择**抹掉**
     * （界面回到服务端的老值，用户以为没点上）。
     * 偏好那边有 `selected.length === 0` 的防护，常住区这边也要有。
     */
    if (districtCode.value === null) {
      districtCode.value = me.districtCode;
    }
  } catch (error) {
    if (isUnauthorized(error)) {
      store.clear();
      return;
    }
    errorText.value = messageOf(error);
  }
}

function isSelected(label: PreferenceSubTag): boolean {
  return selected.value.includes(label);
}

function toggle(label: PreferenceSubTag) {
  selected.value = isSelected(label)
    ? selected.value.filter((item) => item !== label)
    : [...selected.value, label];
  errorText.value = "";
}

/** 授权登录：勾协议 → 拿凭证 → 提交偏好与常住区 → 登录成功。 */
async function onLogin() {
  console.error("[onLogin] called, agreed=", agreed.value, "busy=", busy.value);
  if (!agreed.value) {
    uni.showToast({
      title: "请先同意服务协议与隐私政策",
      icon: "none",
      // ⚠️ **mask: false 是关键** —— 默认的 mask 会盖一层全屏遮罩，
      // 提示期间用户点不了别的地方（依据 frontend-ui-conventions.md 模块二）
      mask: false,
      duration: 1500,
    });
    return;
  }
  busy.value = true;
  errorText.value = "";
  try {
    console.error("[onLogin] calling getWechatAuthCode()");
    const code = await getWechatAuthCode();
    console.error("[onLogin] got code:", code);
    await doLogin(code);
    console.error("[onLogin] doLogin succeeded");
  } catch (error) {
    console.error("[onLogin] error:", error);
    // 本机没配 WECHAT_APP_ID → 真授权必然 503，开发环境退回固定码
    if (isServiceUnavailable(error) && !isProduction()) {
      try {
        await doLogin(devAuthCode());
      } catch (fallbackError) {
        errorText.value = messageOf(fallbackError);
      }
    } else {
      errorText.value = messageOf(error);
    }
  } finally {
    busy.value = false;
  }
}

async function doLogin(code: string) {
  const payload: WechatLoginRequest = { code };
  /**
   * ⚠️ **同时提交类目与细分标签**：
   * - `preferenceSubTags` = 用户**真正勾的那几个**（回显靠它，1:1 不摊开）；
   * - `preferenceTags` = 由细分标签推导的类目（老客户端 / 别的消费方认这个）。
   * 服务端以细分标签为准（类目由它推导），两份不会各说各话。
   */
  const tags = toPreferenceTags(selected.value);
  if (tags.length > 0) payload.preferenceTags = tags;
  if (selected.value.length > 0)
    payload.preferenceSubTags = [...selected.value];
  const district = currentDistrict();
  if (district) {
    payload.homeDistrictCode = district.code;
    if (district.cityCode) payload.homeCityCode = district.cityCode;
  }

  const result = await authApi.loginWithWechat(payload);
  store.setSession(result.accessToken, result.user);
  uni.showToast({
    title: "登录成功",
    icon: "success",
    mask: false,
    duration: 1500,
  });
  await refreshProfile();
  /**
   * ⚠️ **登录成功后落到活动广场页**。
   *
   * 落点改过两次，各有各的理由：
   *   · `0008a-2`：偏好设置页 → **AI 找局页**（当时还没有别的主页面）；
   *   · `0008b`：**AI 找局页 → 活动广场页** —— 设计稿 C02 的顶栏标题就是
   *     「首页」、底部导航的第一项也是「广场」，广场才是这套设计里的首页；
   *     广场页上有「AI 找局」入口通往找局页，链路不断。
   *
   * 用 `redirectTo` 而不是 `navigateTo` —— 广场页是**主页面**，
   * `redirectTo` 把本页换出页面栈 → 用户按返回键不会退回到登录页。
   *
   * 延后一点再跳，是为了让「登录成功」这个提示先出现在屏幕上。
   */
  setTimeout(() => {
    uni.redirectTo({ url: "/pages/plaza/index" });
  }, 600);
}

/** 已登录态：保存偏好与常住区。 */
async function onSave() {
  busy.value = true;
  errorText.value = "";
  try {
    const payload: UpdatePreferencesRequest = {
      // 提交空数组 = 清空偏好（与「不提交」是两件事）
      preferenceTags: toPreferenceTags(selected.value),
      // ⚠️ 细分标签也要提交 —— 否则回显只能按类目摊开
      preferenceSubTags: [...selected.value],
    };
    const district = currentDistrict();
    if (district) {
      payload.homeDistrictCode = district.code;
      if (district.cityCode) payload.homeCityCode = district.cityCode;
    }

    const result = await userApi.updatePreferences(payload);
    const profile = store.profile;
    if (profile) {
      store.applyProfile({
        ...profile,
        preferenceTags: result.preferenceTags,
        preferenceSubTags: result.preferenceSubTags,
        city: result.city,
        district: result.district,
        cityCode: result.cityCode,
        districtCode: result.districtCode,
      });
    }
    uni.showToast({
      title: "已保存",
      icon: "success",
      mask: false,
      duration: 1500,
    });
  } catch (error) {
    errorText.value = messageOf(error);
    if (isUnauthorized(error)) store.clear();
  } finally {
    busy.value = false;
  }
}

function onLogout() {
  store.clear();
  selected.value = [];
  districtCode.value = null;
  errorText.value = "";
}

function currentDistrict(): AdministrativeDivisionDto | undefined {
  return divisions.value.find((d) => d.code === districtCode.value);
}

function isServiceUnavailable(error: unknown): boolean {
  return (
    error instanceof ApiError && error.code === "WECHAT_SERVICE_UNAVAILABLE"
  );
}

/** 把后端的错误码翻成人话 —— 不同原因要给出不同的引导。 */
function messageOf(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case "WECHAT_AUTH_FAILED":
        return "微信授权失败，请重新授权";
      case "WECHAT_SERVICE_UNAVAILABLE":
        return "微信授权服务暂时不可用，请稍后再试";
      case "PREFERENCE_TAG_INVALID":
        return "偏好标签不合法，请重新选择";
      case "VALIDATION_ERROR":
        return "常住区域无法识别，请重新选择";
      case "UNAUTHORIZED":
        return "登录已过期，请重新登录";
      default:
        return error.message;
    }
  }
  return error instanceof Error ? error.message : "网络异常，请稍后重试";
}
</script>

<template>
  <view class="page">
    <!-- 顶部标题栏（设计稿：半透明毛玻璃 + 居中标题） -->
    <view class="topbar">
      <view class="topbar__side">
        <view v-if="canGoBack" class="topbar__back" @click="onBack">
          <image class="ic" :src="iconUrl('arrowBack')" mode="aspectFit" />
        </view>
      </view>
      <text class="topbar__title">{{
        isLoggedIn ? "偏好设置" : "授权登录"
      }}</text>
      <view class="topbar__pill">
        <text class="topbar__icon topbar__icon--lg">⋯</text>
        <view class="topbar__divider" />
        <text class="topbar__icon">◉</text>
      </view>
    </view>

    <!--
      用**页面原生滚动**，不用 `scroll-view` ——
      弹层（常住区选择）的遮罩是 `position: fixed`，
      放在 `scroll-view` 里会被它自己的滚动容器裁掉（遮罩只盖住下半屏）。
      设计稿要的就是「固定顶栏 + 内容滚动」，原生滚动正好是这个行为。
    -->
    <view class="scroll">
      <view class="content">
        <!-- 环境光斑 -->
        <view class="cb-glow glow--a" />
        <view class="cb-glow glow--b" />

        <!-- 品牌区 -->
        <view class="hero">
          <view class="brand">
            <view class="brand__tile">
              <image
                class="ic brand__icon"
                :src="iconUrl('explore')"
                mode="aspectFit"
              />
            </view>
            <view class="brand__spark">
              <image
                class="ic brand__spark-icon"
                :src="iconUrl('autoAwesome')"
                mode="aspectFit"
              />
            </view>
          </view>
          <view class="hero__badge">
            <view class="hero__dot" />
            <text class="hero__badge-text">AI 意图驱动 · 线下活动即刻组队</text>
          </view>
          <text class="hero__title">一句话找到同频搭子局</text>
          <text class="hero__subtitle">
            基于意图识别与智能混合检索，高效匹配你想要的线下运动、探店与潮流活动。
          </text>
        </view>

        <!-- 偏好卡片 -->
        <view class="card cb-glass">
          <view class="card__head">
            <view class="card__icon">
              <image class="ic" :src="iconUrl('tune')" mode="aspectFit" />
            </view>
            <view class="card__headtext">
              <text class="card__title">初始化活动偏好</text>
              <text class="card__sub">生成专属 AI 初始匹配画像（可多选）</text>
            </view>
            <text class="card__count">已选 {{ selectedCount }} 项</text>
          </view>

          <view v-for="group in groups" :key="group.key" class="group">
            <view class="group__head">
              <image
                class="ic group__icon"
                :src="iconUrl(group.icon)"
                mode="aspectFit"
              />
              <text class="group__title">{{ group.title }}</text>
            </view>
            <view class="group__chips">
              <view
                v-for="option in group.options"
                :key="option.label"
                class="cb-chip"
                :class="{ 'cb-chip--active': isSelected(option.label) }"
                @click="toggle(option.label)"
              >
                <text>{{ option.label }}</text>
              </view>
            </view>
          </view>
        </view>

        <!--
          常住区 —— **只在已登录态出现**。
          未登录时不该出现「常住区域」：那是登录之后才能保存的设置。
          ⚠️ 用 `v-if` 严格按 token 状态控制，不靠样式隐藏（隐藏的元素还在 DOM 里）。
        -->
        <view v-if="isLoggedIn" class="card cb-glass">
          <view class="card__head">
            <view class="card__icon">
              <image class="ic" :src="iconUrl('place')" mode="aspectFit" />
            </view>
            <view class="card__headtext">
              <text class="card__title">常住区域</text>
              <text class="card__sub"
                >用于就近匹配（只到区域粒度，不做精确距离）</text
              >
            </view>
          </view>
          <DistrictPicker
            v-model="districtCode"
            :divisions="divisions"
            :disabled="loadingDistricts || districtsFailed"
            @open="sheetVisible = true"
          />
        </view>

        <!-- 主行动：未登录 = 授权登录；已登录 = 保存偏好与常住区 -->
        <button
          v-if="!isLoggedIn"
          class="cta cb-gradient cb-press"
          :disabled="busy"
          @click="onLogin()"
        >
          <image
            class="ic cta__icon"
            :src="iconUrl('wechat')"
            mode="aspectFit"
          />
          <text class="cta__text">{{
            busy ? "处理中…" : "微信一键授权登录"
          }}</text>
        </button>

        <button
          v-else
          class="cta cb-gradient cb-press"
          :disabled="busy"
          @click="onSave()"
        >
          <text class="cta__text">{{
            busy ? "处理中…" : "保存偏好与常住区"
          }}</text>
        </button>

        <!-- 退出登录：**纯文本按钮**（无边框无背景），只在已登录态出现 -->
        <button v-if="isLoggedIn" class="ghost" @click="onLogout">
          <text class="ghost__text">退出登录</text>
        </button>

        <!-- 错误提示（失败与「没有数据」必须分开） -->
        <view v-if="errorText" class="error">
          <text class="error__icon">⚠️</text>
          <text class="error__text">{{ errorText }}</text>
        </view>

        <!--
          协议 —— **只在未登录态出现**。
          ⚠️ 登录后还留着协议勾选框是残留 Bug：已登录的用户不该再被要求「同意协议」。
        -->
        <view v-if="!isLoggedIn" class="agreement" @click="agreed = !agreed">
          <view
            class="agreement__box"
            :class="{ 'agreement__box--on': agreed }"
          >
            <text v-if="agreed" class="agreement__check">✓</text>
          </view>
          <text class="agreement__text">
            已阅读并同意<text class="agreement__link"
              >《CityBuddy 用户服务协议》</text
            >与<text class="agreement__link">《隐私保护政策》</text
            >。微信授权将仅用于身份验证与组队联络。
          </text>
        </view>

        <!--
          合规说明 —— **只在未登录态出现**。
          已登录后这页是「偏好设置」，不该再挂着授权页的合规文案。
        -->
        <view v-if="!isLoggedIn" class="trust">
          <view class="trust__badge">
            <image class="ic" :src="iconUrl('verifiedUser')" mode="aspectFit" />
          </view>
          <view class="trust__text">
            <text class="trust__title">官方报名与预约工具标准合规</text>
            <text class="trust__sub"
              >严格履行加密机制，零私聊无骚扰，专注纯净活动组队</text
            >
          </view>
        </view>
      </view>
    </view>

    <!-- 常住区弹层 —— 挂在页面根级（玻璃卡片的 backdrop-filter 会困住 fixed 遮罩） -->
    <DistrictSheet
      v-model="districtCode"
      v-model:visible="sheetVisible"
      :divisions="divisions"
    />
  </view>
</template>

<style scoped lang="scss">
.page {
  min-height: 100vh;
  /* 最外层容器裁掉横向溢出（环境光斑故意溢出画布，但不能撑宽文档） */
  width: 100%;
  max-width: 100%;
  overflow-x: hidden;
  box-sizing: border-box;
  background: var(--cb-surface);
}

/* 图标 —— 引用 `static/icons/` 下的 SVG 文件（见 constants/icons.ts） */
.ic {
  flex-shrink: 0;
}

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

.topbar__side {
  position: absolute;
  left: var(--cb-space-lg);
  width: 150rpx;
}

/* 返回箭头（从找局页的「设置」进来时才有） */
.topbar__back {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 64rpx;
  height: 64rpx;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.8);
  box-shadow: 0 2rpx 16rpx rgba(0, 0, 0, 0.04);
}

.topbar__back .ic {
  width: 32rpx;
  height: 32rpx;
}

.topbar__title {
  font-size: var(--cb-font-headline-sm);
  line-height: var(--cb-lh-headline-sm);
  font-weight: 700;
  color: var(--cb-on-surface);
}

/* 顶栏右侧胶囊 —— 设计稿：`bg-surface-container-lowest/80 backdrop-blur-md
   rounded-full shadow-[0_1px_8px_rgba(0,0,0,0.04)]`（**没有边框**） */
.topbar__pill {
  position: absolute;
  right: var(--cb-space-lg);
  display: flex;
  align-items: center;
  gap: var(--cb-space-sm);
  padding: 4rpx var(--cb-space-sm);
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.8);
  backdrop-filter: blur(24rpx);
  -webkit-backdrop-filter: blur(24rpx);
  box-shadow: 0 2rpx 16rpx rgba(0, 0, 0, 0.04);
}

/* more_horiz 16px / radio_button_checked 14px */
.topbar__icon {
  font-size: 27rpx;
  line-height: 1;
  color: var(--cb-on-surface-variant);
}

.topbar__icon--lg {
  font-size: 31rpx;
}

/* 分隔线 `w-px h-3 bg-outline-variant/40` */
.topbar__divider {
  width: 1rpx;
  height: 24rpx;
  background: rgba(199, 196, 216, 0.4);
}

.scroll {
  padding-top: calc(108rpx + env(safe-area-inset-top, 0px));
  min-height: 100vh;
}

.content {
  position: relative;
  /* ⚠️ 显式 `z-index: 0` → `.content` 自己成为层叠上下文，
   * 下面的光斑才能用 `z-index: -1` 压到内容之下（而不是沉到页面紫底之下）。 */
  z-index: 0;
  padding: var(--cb-space-lg) var(--cb-space-lg)
    calc(env(safe-area-inset-bottom, 0px) + var(--cb-space-xl));
  display: flex;
  flex-direction: column;
  gap: var(--cb-space-xl);
}

/* 环境光斑 —— 设计稿：`bg-primary-container/10` 与 `bg-secondary/10`，`blur-3xl`（64px）
 *
 * ⚠️ **它们要「出血到画布外」，但不能把文档撑宽** ——
 * 所以用 **transform 移位**而不是 `left/right: 负值`：
 * 绝对定位的负偏移**会撑大可滚动区域**（→ 横向滚动条、右侧内容被截断），
 * 而 transform **不参与布局** → 视觉上照样出血，布局上一点不溢出。
 */
/**
 * ⚠️ 光斑必须**压在内容下面**：绝对定位的元素在 CSS 绘制顺序里排在普通流内容**之上**，
 * 不给 `-1` 的话它会画在白卡上面，把卡片染一层紫（找局页的「重置」按钮就是这么被盖住的）。
 */
.cb-glow {
  z-index: -1;
}

.glow--a {
  top: -92rpx;
  left: 0;
  width: 431rpx;
  height: 431rpx;
  background: rgba(79, 70, 229, 0.1);
  transform: translateX(-123rpx);
}

.glow--b {
  top: 369rpx;
  right: 0;
  width: 461rpx;
  height: 461rpx;
  background: rgba(113, 42, 226, 0.1);
  transform: translateX(92rpx);
}

/* ---------- 品牌区 ---------- */
.hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding-top: var(--cb-space-md);
}

.brand {
  position: relative;
  width: 154rpx;
  height: 154rpx;
  margin-bottom: var(--cb-space-lg);
}

/* 品牌方块 —— 设计稿：`bg-gradient-to-tr from-primary via-primary-container to-secondary
   opacity-90` + **内层白色磨砂层**（`inset-[1.5px] bg-surface-container-lowest/20 backdrop-blur-md`） */
.brand__tile {
  position: absolute;
  inset: 0;
  border-radius: var(--cb-radius-lg);
  background-image: linear-gradient(
    135deg,
    var(--cb-primary) 0%,
    var(--cb-primary-container) 45%,
    var(--cb-secondary) 100%
  );
  opacity: 0.9;
  display: flex;
  align-items: center;
  justify-content: center;
  /* 多层柔和弥散阴影：近层偏紧 / 中层弥散 / 远层更大更淡 */
  box-shadow:
    0 12rpx 24rpx -6rpx rgba(79, 70, 229, 0.28),
    0 24rpx 60rpx -12rpx rgba(79, 70, 229, 0.22),
    0 40rpx 90rpx -20rpx rgba(113, 42, 226, 0.18);
}

/* 内层磨砂层（设计稿的第二层） */
.brand__tile::after {
  content: "";
  position: absolute;
  inset: 3rpx;
  border-radius: var(--cb-radius-lg);
  background: rgba(255, 255, 255, 0.2);
  backdrop-filter: blur(20rpx);
  -webkit-backdrop-filter: blur(20rpx);
  /* 紫色底座的**深紫细内描边**（加在这一层上才看得见） */
  box-shadow: inset 0 0 0 2rpx rgba(40, 26, 150, 0.55);
}

/* 中心图标：引用 static/icons/explore.svg —— 白圈缩小到 31px */
.brand__icon {
  position: relative;
  z-index: 1;
  width: 60rpx;
  height: 60rpx;
}

/* 品牌角标 —— 设计稿有 `animate-bounce`（1s 无限循环，位移 -25%） */
.brand__spark {
  position: absolute;
  top: -8rpx;
  right: -8rpx;
  z-index: 2;
  width: 46rpx;
  height: 46rpx;
  border-radius: 999rpx;
  background: var(--cb-tertiary-fixed);
  /* 2px 白圈 —— 让绿标与紫色底座「切」开 */
  border: 4rpx solid #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 6rpx 16rpx rgba(0, 0, 0, 0.12);
  animation: cb-bounce 1s infinite;
}

/* Tailwind 的 `animate-bounce`：中点上抬 25% */
@keyframes cb-bounce {
  0%,
  100% {
    transform: translateY(0);
  }
  50% {
    transform: translateY(-25%);
  }
}

/* auto_awesome 14px */
.brand__spark-icon {
  width: 27rpx;
  height: 27rpx;
}

/* 徽章 —— 设计稿：`bg-surface-container-high text-primary` + `bg-primary` 的圆点 */
.hero__badge {
  display: inline-flex;
  align-items: center;
  gap: var(--cb-space-xs);
  padding: 8rpx var(--cb-space-md);
  border-radius: 999rpx;
  background: var(--cb-surface-container-high);
  box-shadow: 0 2rpx 8rpx rgba(15, 23, 42, 0.05);
  margin-bottom: var(--cb-space-sm);
}

.hero__dot {
  width: 12rpx;
  height: 12rpx;
  border-radius: 999rpx;
  background: var(--cb-primary);
}

.hero__badge-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  font-weight: 600;
  color: var(--cb-primary);
}

.hero__title {
  font-size: var(--cb-font-headline-md);
  line-height: var(--cb-lh-headline-md);
  font-weight: 800;
  letter-spacing: -0.02em;
  color: var(--cb-on-surface);
  text-align: center;
}

.hero__subtitle {
  margin-top: 12rpx;
  max-width: 540rpx;
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
  text-align: center;
}

/* ---------- 卡片 ---------- */
.card {
  border-radius: var(--cb-radius-lg);
  padding: var(--cb-space-lg);
}

.card__head {
  display: flex;
  align-items: center;
  gap: var(--cb-space-md);
  padding-bottom: var(--cb-space-md);
}

.card__icon {
  width: 54rpx;
  height: 54rpx;
  border-radius: var(--cb-radius-md);
  background: var(--cb-primary-fixed);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--cb-on-primary-fixed-variant);
}

.card__icon .ic {
  width: 31rpx;
  height: 31rpx;
}

.card__headtext {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.card__title {
  font-size: var(--cb-font-label-lg);
  line-height: var(--cb-lh-label-lg);
  font-weight: 700;
  color: var(--cb-on-surface);
}

.card__sub {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
  margin-top: 4rpx;
}

.card__count {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  font-weight: 600;
  color: var(--cb-primary);
  padding: 4rpx 16rpx;
  border-radius: 999rpx;
  background: var(--cb-surface-container);
}

.group {
  padding-top: var(--cb-space-md);
}

/* 设计稿：第一组 pt-2，后面几组 pt-3 */
.group:first-of-type {
  padding-top: var(--cb-space-sm);
}

.group__head {
  display: flex;
  align-items: center;
  gap: 12rpx;
  margin-bottom: 12rpx;
}

.group__icon {
  width: 27rpx;
  height: 27rpx;
}

.group__title {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  font-weight: 600;
  color: var(--cb-on-surface-variant);
}

.group__chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--cb-space-sm);
}

/* ---------- 主按钮 ---------- */
.cta {
  width: 100%;
  height: 92rpx;
  border-radius: 999rpx;
  border: none;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--cb-space-sm);
  box-shadow: 0 24rpx 48rpx -12rpx rgba(79, 70, 229, 0.25);
  color: var(--cb-on-primary);
}

.cta__icon {
  width: 38rpx;
  height: 38rpx;
}

.cta__text {
  font-size: var(--cb-font-label-lg);
  line-height: var(--cb-lh-label-lg);
  font-weight: 700;
  color: var(--cb-on-primary);
}

.cta[disabled] {
  opacity: 0.7;
}

/* 退出登录 —— **纯文本按钮**：无边框、无背景、水平居中、14px、#999 */
.ghost {
  width: 100%;
  background: transparent;
  border: none;
  padding: var(--cb-space-md) 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* uni-app 的 button 有一条默认的 ::after 边框 —— 要一起去掉 */
.ghost::after {
  border: none;
}

.ghost__text {
  font-size: var(--cb-font-label-lg);
  line-height: var(--cb-lh-label-lg);
  color: #999999;
  transition: opacity 0.12s ease;
}

/* 按压反馈：只变透明度，不动位置 */
.ghost:active .ghost__text {
  opacity: 0.5;
}

/* ---------- 错误提示 ---------- */
.error {
  display: flex;
  align-items: center;
  gap: var(--cb-space-sm);
  padding: var(--cb-space-md) var(--cb-space-lg);
  border-radius: var(--cb-radius-md);
  background: var(--cb-error-container);
}

.error__icon {
  font-size: 26rpx;
}

.error__text {
  flex: 1;
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-error);
}

/* ---------- 协议 ---------- */
.agreement {
  display: flex;
  align-items: flex-start;
  gap: var(--cb-space-sm);
  padding: 0 4rpx;
}

.agreement__box {
  width: 32rpx;
  height: 32rpx;
  margin-top: 2rpx;
  border-radius: 8rpx;
  background: var(--cb-surface-container);
  display: flex;
  align-items: center;
  justify-content: center;
}

.agreement__box--on {
  background: var(--cb-primary);
}

.agreement__check {
  font-size: 22rpx;
  color: var(--cb-on-primary);
  font-weight: 700;
}

.agreement__text {
  flex: 1;
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-outline);
}

/* 设计稿：协议名是链接（text-primary），其余是弱化的 outline */
.agreement__link {
  color: var(--cb-primary);
}

/* ---------- 合规说明 ---------- */
.trust {
  display: flex;
  align-items: center;
  gap: var(--cb-space-md);
  padding: 27rpx var(--cb-space-lg);
  border-radius: var(--cb-radius-lg);
  background: var(--cb-surface-container-low);
}

.trust__badge {
  width: 64rpx;
  height: 64rpx;
  border-radius: 999rpx;
  background: rgba(0, 83, 56, 0.1);
  display: flex;
  align-items: center;
  justify-content: center;
}

.trust__badge .ic {
  width: 35rpx;
  height: 35rpx;
}

.trust__text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.trust__title {
  font-size: var(--cb-font-label-md);
  line-height: var(--cb-lh-label-md);
  font-weight: 600;
  color: var(--cb-on-surface);
}

.trust__sub {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
  margin-top: 2rpx;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
