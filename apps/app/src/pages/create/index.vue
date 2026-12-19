<script setup lang="ts">
/**
 * C 端发起活动页（设计稿 C04）。
 *
 * ⚠️ **设计稿是视觉稿，不是数据稿** —— 逐条处置：
 *   ① 「距你 2.3km」→ **不显示**：契约里没有距离维度，前端算出来的是前端自己编的；
 *   ② 「重新定位」（my_location）→ **不做**：本期地理粒度只到行政区划，
 *      且小程序的位置授权要隐私声明；改成「选区 + 详细地址」；
 *   ③ 「官方图片安全检测通过」→ **不这么说**：合规检测发生在**发局时**，
 *      选完图还没检测过 → 改成「发布时将进行安全检测」；
 *   ④ 「更多类型」→ **不需要**：契约的 7 个类目一次列全（复用广场页那份映射表）；
 *   ⑤ 「场地设施说明 / 装备清单」→ **本轮不做输入位**：设计稿没画，
 *      发局页的字段清单里也没有（0008b 加了后端字段，详情页那一行不填就不显示）。
 *
 * ⚠️ **手机号不进合规规则层**（后端那条）—— 前端也**不做**「手机号像不像引流」的判断，
 * 只做**格式**校验（11 位、以 1 开头）。
 */
import { computed, ref } from "vue";
import { onLoad } from "@dcloudio/uni-app";
import type { AdministrativeDivisionDto } from "@citybuddy/api-client";
// 人数下限来自跨端契约（**不在前端另写一个 3**）：平台成局门槛
import { MinActivityCapacity } from "@citybuddy/shared";
import { activityApi } from "@/api/activity";
import { geoApi } from "@/api/geo";
import { ApiError, isUnauthorized } from "@/api/client";
import { useUserStore } from "@/stores/user";
import { iconUrl } from "@/constants/icons";
import { ACTIVITY_CATEGORY_OPTIONS } from "@/constants/activity-categories";
import {
  publishErrorMessage,
  publishFieldErrorText,
} from "@/utils/activity-view";
import {
  CancelledError,
  pickCoverImage,
  uploadCoverToStorage,
} from "@/utils/upload";
import DistrictPicker from "@/components/district-picker.vue";
import DistrictSheet from "@/components/district-sheet.vue";

const store = useUserStore();

// ---------------------------------------------------------------- 表单状态

const title = ref("");
const category = ref<string>("sports");
const districtCode = ref<string | null>(null);
const address = ref("");
const meetingFeature = ref("");
const hostContactPhone = ref("");
const capacity = ref(4);
/** 人数上下限 —— 下限是平台成局门槛（契约里的 `MinActivityCapacity`），不在前端另写一个 3 */
const minCapacity = MinActivityCapacity;
const maxCapacity = 500;
const feeMode = ref<"free" | "aa" | "fixed">("aa");
const feeCents = ref<number | null>(null);
const description = ref("");

/** 开始日期（YYYY-MM-DD）。 */
const date = ref("");
/** 开始时刻（HH:mm）。 */
const startClock = ref("19:30");
/** 结束时刻（HH:mm）。 */
const endClock = ref("22:00");

/** 封面图：本地预览路径 + 上传后拿到的对象标识。 */
const coverPreview = ref<string | null>(null);
const coverKey = ref<string | null>(null);
const uploadingCover = ref(false);

/** AI 帮写。 */
const copywriting = ref(false);
const aiGenerated = ref(false);

/** 区划列表（选活动区域用）。 */
const divisions = ref<AdministrativeDivisionDto[]>([]);
const sheetVisible = ref(false);

/** 提交中 / 失败信息。 */
const submitting = ref(false);
const failed = ref(false);
const errorText = ref("");
/** 指出**是哪一项**不合法（对应高亮的字段）。 */
const badField = ref<string | null>(null);

/** 默认日期：下一个周六。 */
function nextSaturday(): Date {
  const now = new Date();
  const delta = (6 - now.getDay() + 7) % 7 || 7;
  const date = new Date(now);
  date.setDate(now.getDate() + delta);
  return date;
}

function ymd(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

onLoad(() => {
  date.value = ymd(nextSaturday());
  void loadDistricts();
});

async function loadDistricts() {
  try {
    divisions.value = await geoApi.listDistricts();
  } catch {
    // ⚠️ **区划拉不到不是致命错误** —— 用户仍然可以只填详细地址提交，
    // 区划是可选的（城市必选那一条由后端从区划推导，不填则取用户常住城市）。
    divisions.value = [];
  }
}

// ---------------------------------------------------------------- 派生值

/** 选中的区划（可能是城市本身，也可能是某个区）。 */
const pickedDivision = computed(() =>
  divisions.value.find((d) => d.code === districtCode.value),
);

/**
 * 城市名（区划里取；没有区划就用用户的常住城市）。
 *
 * ⚠️ **兜底不写死城市名**（0012 之前这里是 `?? "上海"`）：
 * 平台支持多城市后，写死一个城市名 = 杭州用户发局被记到上海。
 * 兜底顺序：所选区划 → 用户常住城市（按 `cityCode` 在区划列表里查名）
 * → 用户资料里的城市名 → **区划列表里的第一座城市**（接口给的，不是前端硬编码）。
 *
 * ⚠️ 最后一档只在「用户没选区、没常住城市」时才会走到，
 * 而 `city` 是后端必填项（`MinLength(1)`）—— 给不出城市名就发不了局，
 * 所以宁可取接口返回的第一座城市，也不留空。
 */
const cityName = computed(() => {
  const division = pickedDivision.value;
  if (division?.cityCode) {
    const city = divisions.value.find((d) => d.code === division.cityCode);
    return city?.name ?? division.name;
  }
  if (division) return division.name;
  const homeCityCode = store.profile?.cityCode;
  if (homeCityCode) {
    const homeCity = divisions.value.find((d) => d.code === homeCityCode);
    if (homeCity) return homeCity.name;
  }
  if (store.profile?.city) return store.profile.city;
  // 区划列表里第一座城市（城市项的 cityCode 为 null）
  return divisions.value.find((d) => !d.cityCode)?.name ?? "";
});

/** 区名（区划里取，没有就留空）。 */
const districtName = computed(() => {
  const division = pickedDivision.value;
  if (!division) return "";
  // 选的就是城市本身 → 没有区名
  if (!division.cityCode) return "";
  return division.name;
});

/** 时长（分钟）—— 结束时刻 - 开始时刻。 */
const durationMinutes = computed(() => {
  const start = toMinutes(startClock.value);
  const end = toMinutes(endClock.value);
  if (start === null || end === null) return 120;
  const diff = end - start;
  // ⚠️ **结束早于开始 → 兜底 120 分钟** —— 那说明用户填错了，
  // 让后端去拒（`durationMinutes` 有 15–1440 的校验）比前端自己编一个好。
  return diff > 0 ? diff : 120;
});

function toMinutes(clock: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(clock);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

/** 开始时刻（ISO8601）—— 本地时区。 */
function scheduledAtIso(): string {
  const [year, month, day] = date.value.split("-").map(Number);
  const [hour, minute] = startClock.value.split(":").map(Number);
  return new Date(year, month - 1, day, hour, minute, 0, 0).toISOString();
}

/** 人数步进 —— 减号到成局门槛就点不动（模板里同步置灰）。 */
function decreaseCapacity() {
  capacity.value = Math.max(minCapacity, capacity.value - 1);
}

function increaseCapacity() {
  capacity.value = Math.min(maxCapacity, capacity.value + 1);
}

/** 能不能提交（前端只拦**明显**不行的，剩下的交给后端判）。 */
const canSubmit = computed(() => {
  if (submitting.value) return false;
  if (!title.value.trim()) return false;
  if (!date.value) return false;
  if (!startClock.value || !endClock.value) return false;
  if (capacity.value < minCapacity || capacity.value > maxCapacity)
    return false;
  return true;
});

/** 费用金额（分）—— 固定费用模式下必填。 */
const feeAmountYuan = computed({
  get: () => (feeCents.value === null ? "" : (feeCents.value / 100).toString()),
  set: (value: string) => {
    const trimmed = String(value).trim();
    if (!trimmed) {
      feeCents.value = null;
      return;
    }
    const yuan = Number(trimmed);
    feeCents.value =
      Number.isFinite(yuan) && yuan >= 0 ? Math.round(yuan * 100) : null;
  },
});

// ---------------------------------------------------------------- 交互

function toast(title: string) {
  uni.showToast({ title, icon: "none", mask: false });
}

/** 选封面图 → 要上传地址 → 直传对象存储。 */
async function onPickCover() {
  if (uploadingCover.value) return;
  try {
    const picked = await pickCoverImage();
    uploadingCover.value = true;
    // ⚠️ **顺序不能反**：对象标识（coverKey）是后端签发的，
    // 必须先要地址、拿到 key，再把文件 PUT 上去。
    const ticket = await activityApi.coverUploadUrl({
      fileName: picked.fileName,
      contentType: picked.contentType,
      size: picked.size,
    });
    await uploadCoverToStorage({
      uploadUrl: ticket.uploadUrl,
      path: picked.path,
      contentType: picked.contentType,
    });
    coverPreview.value = picked.path;
    coverKey.value = ticket.coverKey;
  } catch (error: unknown) {
    if (error instanceof CancelledError) return;
    errorText.value = error instanceof Error ? error.message : "封面图上传失败";
    failed.value = true;
  } finally {
    uploadingCover.value = false;
  }
}

/** AI 帮写文案。 */
async function onCopywriting() {
  if (copywriting.value) return;
  copywriting.value = true;
  try {
    const result = await activityApi.copywriting({
      title: title.value.trim(),
      description: description.value,
      category: category.value as never,
      city: cityName.value,
      scheduledAt: scheduledAtIso(),
      capacity: capacity.value,
      feeMode: feeMode.value,
      ...(feeCents.value === null ? {} : { feeCents: feeCents.value }),
    });
    title.value = result.title;
    description.value = result.description;
    // ⚠️ **帮写失败时后端回显的是用户自己的输入**（engine: "fallback"）——
    // 那时要明确告知「生成失败」，别让用户以为这是模型写的。
    aiGenerated.value = result.engine === "ai";
    if (result.engine === "fallback") {
      toast("文案生成失败，已保留你填写的内容");
    }
  } catch (error: unknown) {
    toast(
      error instanceof Error && error.message
        ? error.message
        : "文案生成失败，请稍后重试",
    );
  } finally {
    copywriting.value = false;
  }
}

/** 提交发布。 */
async function onSubmit() {
  if (!canSubmit.value) {
    failed.value = true;
    errorText.value = "请先补全活动主题、时间与人数";
    return;
  }
  submitting.value = true;
  failed.value = false;
  errorText.value = "";
  badField.value = null;

  try {
    const created = await activityApi.create({
      title: title.value.trim(),
      category: category.value as never,
      city: cityName.value,
      ...(districtName.value ? { district: districtName.value } : {}),
      ...(address.value.trim() ? { address: address.value.trim() } : {}),
      ...(meetingFeature.value.trim()
        ? { meetingFeature: meetingFeature.value.trim() }
        : {}),
      ...(hostContactPhone.value.trim()
        ? { hostContactPhone: hostContactPhone.value.trim() }
        : {}),
      // ⚠️ **坐标不传** —— 本期地理粒度只到行政区划（PRD §4.1），
      // 而**没有任何查询读这两个坐标** → 传了也是装饰。
      scheduledAt: scheduledAtIso(),
      durationMinutes: durationMinutes.value,
      capacity: capacity.value,
      feeMode: feeMode.value,
      ...(feeCents.value === null ? {} : { feeCents: feeCents.value }),
      ...(description.value.trim()
        ? { description: description.value.trim() }
        : {}),
      ...(coverKey.value ? { coverKey: coverKey.value } : {}),
    });
    toast("发布成功");
    // ⚠️ 用 `redirectTo` —— 发局页不该留在页面栈里（返回键会回到空表单）
    uni.redirectTo({
      url: `/pages/activity-detail/index?id=${created.id}`,
    });
  } catch (error: unknown) {
    if (isUnauthorized(error)) {
      store.clear();
      toast("登录已过期，请重新登录");
      setTimeout(() => uni.redirectTo({ url: "/pages/auth/index" }), 800);
      return;
    }
    failed.value = true;
    if (error instanceof ApiError) {
      errorText.value = publishErrorMessage(error.code);
      // ⚠️ **指明是哪一项** —— 不笼统地说「内容不合法」，
      // 用户不知道该改哪一栏。
      const field = publishFieldErrorText(
        (error.details as { field?: unknown } | undefined)?.field,
      );
      badField.value = field ?? null;
      if (field) {
        errorText.value = `${field}包含不合规信息，请修改后再发布`;
      }
    } else {
      errorText.value =
        error instanceof Error && error.message
          ? error.message
          : "发布失败，请稍后重试";
    }
  } finally {
    submitting.value = false;
  }
}

function onBack() {
  uni.navigateBack({
    fail: () => uni.redirectTo({ url: "/pages/plaza/index" }),
  });
}
</script>

<template>
  <view class="page">
    <!-- 顶栏（固定） -->
    <view class="topbar">
      <view class="topbar__side" @click="onBack">
        <image
          class="ic topbar__back"
          :src="iconUrl('arrowBack')"
          mode="aspectFit"
        />
      </view>
      <text class="topbar__title">发起活动</text>
      <view class="topbar__side" />
    </view>

    <view class="content">
      <!-- 头部横幅 -->
      <view class="hero">
        <view class="hero__badge">
          <image
            class="ic hero__badge-icon"
            :src="iconUrl('verifiedUser')"
            mode="aspectFit"
          />
          <text class="hero__badge-text">绿网守护 · 履约互助</text>
        </view>
        <text class="hero__title">发起新活动 · 召集同城搭子</text>
        <text class="hero__sub">真实搭子面对面组队，零距离感受城市烟火气</text>
      </view>

      <!-- 封面图 -->
      <view class="card cb-glass">
        <view class="card__label">主题封面</view>
        <view class="cover" @click="onPickCover">
          <image
            v-if="coverPreview"
            class="cover__image"
            :src="coverPreview"
            mode="aspectFill"
          />
          <view v-else class="cover__empty">
            <image
              class="ic cover__icon"
              :src="iconUrl('photoCamera')"
              mode="aspectFit"
            />
            <text class="cover__hint">{{
              uploadingCover ? "上传中…" : "更换主题封面"
            }}</text>
          </view>
        </view>
        <view class="cover__note">
          <image
            class="ic cover__note-icon"
            :src="iconUrl('shield')"
            mode="aspectFit"
          />
          <!--
            ⚠️ **不说「已通过检测」** —— 合规检测发生在**发局时**，
            选完图还没检测过 → 说「已通过」是骗用户。
          -->
          <text class="cover__note-text">封面图将在发布时进行安全检测</text>
        </view>
      </view>

      <!-- 活动主题 -->
      <view class="card cb-glass">
        <view class="card__label">活动主题</view>
        <input
          class="input"
          placeholder="例如：周六羽毛球局"
          maxlength="60"
          v-model="title"
        />
      </view>

      <!-- 活动分类 -->
      <view class="card cb-glass">
        <view class="card__label">活动分类</view>
        <view class="chips">
          <view
            v-for="option in ACTIVITY_CATEGORY_OPTIONS"
            :key="option.value"
            class="cb-chip"
            :class="{ 'cb-chip--active': category === option.value }"
            @click="category = option.value"
          >
            <text>{{ option.label }}</text>
          </view>
        </view>
      </view>

      <!-- 活动时间 -->
      <view class="card cb-glass">
        <view class="card__label">活动时间</view>
        <view class="row">
          <view class="row__icon">
            <image
              class="ic"
              :src="iconUrl('calendarMonth')"
              mode="aspectFit"
            />
          </view>
          <picker
            mode="date"
            :value="date"
            @change="date = $event.detail.value"
          >
            <view class="picker__field">{{ date || "选择日期" }}</view>
          </picker>
        </view>
        <view class="row">
          <view class="row__icon">
            <image class="ic" :src="iconUrl('schedule')" mode="aspectFit" />
          </view>
          <picker
            mode="time"
            :value="startClock"
            @change="startClock = $event.detail.value"
          >
            <view class="picker__field">{{ startClock }}</view>
          </picker>
          <text class="row__sep">-</text>
          <picker
            mode="time"
            :value="endClock"
            @change="endClock = $event.detail.value"
          >
            <view class="picker__field">{{ endClock }}</view>
          </picker>
        </view>
      </view>

      <!-- 地点 -->
      <view class="card cb-glass">
        <view class="card__label">集合地点</view>
        <!--
          ⚠️ **不申请定位权限** —— 设计稿那个「重新定位」要位置授权
          （小程序还要隐私声明），而本期地理粒度只到行政区划。
        -->
        <DistrictPicker
          v-model="districtCode"
          :divisions="divisions"
          :disabled="divisions.length === 0"
          label="活动区域"
          @open="sheetVisible = true"
        />
        <input
          class="input"
          placeholder="详细地址（例：奥体中心 3 号场）"
          maxlength="200"
          v-model="address"
        />
      </view>

      <!-- 集合特征 -->
      <view class="card cb-glass">
        <view class="card__label">
          集合特征
          <text class="card__label-hint">选填</text>
        </view>
        <input
          class="input"
          placeholder="例：穿蓝色冲锋衣，3 号场门口"
          maxlength="200"
          v-model="meetingFeature"
        />
      </view>

      <!-- 团长联系方式 -->
      <view class="card cb-glass">
        <view class="card__label">
          团长联系方式
          <text class="card__label-hint">选填</text>
        </view>
        <input
          class="input"
          type="number"
          placeholder="报名成功后会展示给该活动的报名者"
          maxlength="11"
          v-model="hostContactPhone"
        />
      </view>

      <!-- 人数上限 —— 下限是**平台成局门槛**，到门槛就把减号置灰禁用 -->
      <view class="card cb-glass">
        <view class="card__label">
          人数上限
          <text class="card__label-hint">满 {{ minCapacity }} 人即成局</text>
        </view>
        <view class="stepper">
          <view
            class="stepper__btn"
            :class="{ 'stepper__btn--disabled': capacity <= minCapacity }"
            @click="decreaseCapacity"
          >
            <text class="stepper__sign">-</text>
          </view>
          <text class="stepper__value">{{ capacity }} 人</text>
          <view
            class="stepper__btn"
            :class="{ 'stepper__btn--disabled': capacity >= maxCapacity }"
            @click="increaseCapacity"
          >
            <text class="stepper__sign">+</text>
          </view>
        </view>
      </view>

      <!-- 费用模式 -->
      <view class="card cb-glass">
        <view class="card__label">费用模式</view>
        <view class="chips">
          <view
            class="cb-chip"
            :class="{ 'cb-chip--active': feeMode === 'aa' }"
            @click="feeMode = 'aa'"
          >
            <text>线下 AA 分摊</text>
          </view>
          <view
            class="cb-chip"
            :class="{ 'cb-chip--active': feeMode === 'free' }"
            @click="feeMode = 'free'"
          >
            <text>免费无需费用</text>
          </view>
          <view
            class="cb-chip"
            :class="{ 'cb-chip--active': feeMode === 'fixed' }"
            @click="feeMode = 'fixed'"
          >
            <text>固定费用</text>
          </view>
        </view>
        <view v-if="feeMode === 'fixed'" class="fee">
          <text class="fee__label">人均费用（元）</text>
          <input
            class="input input--fee"
            type="digit"
            placeholder="0"
            v-model="feeAmountYuan"
          />
        </view>
      </view>

      <!-- 文案 + AI 帮写 -->
      <view class="card cb-glass">
        <view class="card__label">活动文案</view>
        <textarea
          class="textarea"
          placeholder="说说这个局为什么值得来"
          maxlength="2000"
          v-model="description"
        />
        <view class="ai" @click="onCopywriting">
          <image
            class="ic ai__icon"
            :src="iconUrl('autoAwesome')"
            mode="aspectFit"
          />
          <view class="ai__texts">
            <text class="ai__title">
              {{ copywriting ? "生成中…" : "✨ AI 帮写 · 灵感润色" }}
            </text>
            <text class="ai__sub">
              {{
                aiGenerated
                  ? "当前文案由 AI 生成，可继续润色"
                  : "算法秒级提效，也可自己写"
              }}
            </text>
          </view>
        </view>
      </view>

      <!-- 合规告知 -->
      <view class="notice">
        <image
          class="ic notice__icon"
          :src="iconUrl('shield')"
          mode="aspectFit"
        />
        <text class="notice__text">
          本平台支持工具预约，禁止发布敏感或商业营销引流内容；发布内容将实时经过官方内容安全拦截。
        </text>
      </view>

      <!-- 失败提示：**说清楚是哪一项** -->
      <view v-if="failed && errorText" class="error">
        <text class="error__text">{{ errorText }}</text>
      </view>

      <button
        class="cta cb-gradient cb-press"
        :disabled="!canSubmit"
        @click="onSubmit"
      >
        <image
          class="ic cta__icon"
          :src="iconUrl('rocketLaunch')"
          mode="aspectFit"
        />
        <text class="cta__text">{{ submitting ? "发布中…" : "发布活动" }}</text>
      </button>
    </view>

    <!-- 区划弹层必须挂在**页面根级**（玻璃卡片的 backdrop-filter 会困住 fixed 遮罩） -->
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
  background: var(--cb-surface);
  padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 40rpx);
}

/* ---------- 顶栏 ---------- */
.topbar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 112rpx;
  padding-top: env(safe-area-inset-top, 0px);
  padding-left: var(--cb-space-margin);
  padding-right: var(--cb-space-margin);
  background: rgba(250, 248, 255, 0.88);
  backdrop-filter: blur(40rpx);
  -webkit-backdrop-filter: blur(40rpx);
  box-shadow: 0 2rpx 16rpx rgba(15, 23, 42, 0.04);
}

.topbar__title {
  font-size: var(--cb-font-headline-sm);
  line-height: var(--cb-lh-headline-sm);
  font-weight: 600;
  color: var(--cb-on-surface);
}

.topbar__side {
  width: 80rpx;
  display: flex;
  align-items: center;
}

.topbar__back {
  width: 36rpx;
  height: 36rpx;
}

.content {
  padding: calc(env(safe-area-inset-top, 0px) + 132rpx) var(--cb-space-margin) 0;
  display: flex;
  flex-direction: column;
  gap: var(--cb-space-md);
}

/* ---------- 头部横幅 ---------- */
.hero {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
  padding: 8rpx 4rpx 0;
}

.hero__badge {
  display: inline-flex;
  align-self: flex-start;
  align-items: center;
  gap: 6rpx;
  padding: 4rpx 16rpx;
  border-radius: var(--cb-radius-full);
  background: var(--cb-surface-container-high);
}

.hero__badge-icon {
  width: 26rpx;
  height: 26rpx;
}

.hero__badge-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

.hero__title {
  font-size: var(--cb-font-headline-lg);
  line-height: var(--cb-lh-headline-lg);
  font-weight: 700;
  color: var(--cb-on-surface);
}

.hero__sub {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
}

/* ---------- 卡片 ---------- */
.card {
  border-radius: var(--cb-radius-lg);
  padding: 24rpx;
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}

.card__label {
  display: flex;
  align-items: baseline;
  gap: 10rpx;
  font-size: var(--cb-font-label-md);
  line-height: var(--cb-lh-label-md);
  font-weight: 600;
  color: var(--cb-on-surface-variant);
}

.card__label-hint {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  font-weight: 400;
  color: var(--cb-outline);
}

/* ---------- 封面图 ---------- */
.cover {
  position: relative;
  width: 100%;
  height: 340rpx;
  border-radius: var(--cb-radius-md);
  overflow: hidden;
  background: var(--cb-surface-container-low);
  display: flex;
  align-items: center;
  justify-content: center;
}

.cover__image {
  width: 100%;
  height: 100%;
}

.cover__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10rpx;
}

.cover__icon {
  width: 44rpx;
  height: 44rpx;
}

.cover__hint {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
}

.cover__note {
  display: flex;
  align-items: center;
  gap: 8rpx;
}

.cover__note-icon {
  width: 26rpx;
  height: 26rpx;
}

.cover__note-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

/* ---------- 输入 ---------- */
.input {
  width: 100%;
  min-height: 76rpx;
  padding: 0 20rpx;
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container-low);
  border: 1rpx solid var(--cb-outline-variant);
  font-size: var(--cb-font-body-md);
  line-height: var(--cb-lh-body-md);
  color: var(--cb-on-surface);
}

.textarea {
  width: 100%;
  height: 240rpx;
  padding: 20rpx;
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container-low);
  border: 1rpx solid var(--cb-outline-variant);
  font-size: var(--cb-font-body-md);
  line-height: var(--cb-lh-body-md);
  color: var(--cb-on-surface);
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx;
}

/* ---------- 时间行 ---------- */
.row {
  display: flex;
  align-items: center;
  gap: 12rpx;
}

.row__icon {
  width: 36rpx;
  height: 36rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}

.row__sep {
  color: var(--cb-outline);
  font-size: var(--cb-font-body-md);
}

.picker__field {
  flex: 1;
  min-height: 76rpx;
  padding: 0 20rpx;
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container-low);
  border: 1rpx solid var(--cb-outline-variant);
  display: flex;
  align-items: center;
  font-size: var(--cb-font-body-md);
  line-height: var(--cb-lh-body-md);
  color: var(--cb-on-surface);
}

/* ---------- 人数步进器 ---------- */
.stepper {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12rpx 20rpx;
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container-low);
  border: 1rpx solid var(--cb-outline-variant);
}

.stepper__btn {
  width: 56rpx;
  height: 56rpx;
  border-radius: var(--cb-radius-full);
  background: var(--cb-surface-container);
  display: flex;
  align-items: center;
  justify-content: center;
}

/* 到成局门槛（或上限）时置灰 —— 点不动的按钮必须看得出点不动 */
.stepper__btn--disabled {
  opacity: 0.4;
}

.stepper__btn--disabled .stepper__sign {
  color: var(--cb-on-surface-variant);
}

.stepper__sign {
  font-size: 32rpx;
  line-height: 1;
  color: var(--cb-primary);
}

.stepper__value {
  font-size: var(--cb-font-headline-sm);
  line-height: var(--cb-lh-headline-sm);
  font-weight: 600;
  color: var(--cb-on-surface);
}

/* ---------- 费用 ---------- */
.fee {
  display: flex;
  align-items: center;
  gap: 16rpx;
}

.fee__label {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
  flex-shrink: 0;
}

.input--fee {
  flex: 1;
}

/* ---------- AI 帮写 ---------- */
.ai {
  display: flex;
  align-items: center;
  gap: 14rpx;
  padding: 20rpx;
  border-radius: var(--cb-radius-md);
  background: var(--cb-primary-fixed);
}

.ai__icon {
  width: 40rpx;
  height: 40rpx;
}

.ai__texts {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
}

.ai__title {
  font-size: var(--cb-font-label-md);
  line-height: var(--cb-lh-label-md);
  font-weight: 600;
  color: var(--cb-on-primary-fixed-variant);
}

.ai__sub {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

/* ---------- 告知与错误 ---------- */
.notice {
  display: flex;
  align-items: flex-start;
  gap: 10rpx;
  padding: 20rpx;
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container);
}

.notice__icon {
  width: 28rpx;
  height: 28rpx;
}

.notice__text {
  flex: 1;
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

.error {
  padding: 20rpx;
  border-radius: var(--cb-radius-md);
  background: var(--cb-error-container);
}

.error__text {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-error);
}

/* ---------- 主行动 ---------- */
.cta {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10rpx;
  height: 104rpx;
  border-radius: var(--cb-radius-full);
  border: none;
  margin-top: 8rpx;
}

.cta__icon {
  width: 36rpx;
  height: 36rpx;
}

.cta__text {
  font-size: var(--cb-font-headline-sm);
  line-height: var(--cb-lh-headline-sm);
  font-weight: 600;
  color: var(--cb-on-primary);
}
</style>
