<script setup lang="ts">
/**
 * 常住区选择的**底部弹层** —— 自绘，不用原生 `picker`。
 *
 * ⚠️ 原生 picker 是系统控件，与设计稿的玻璃拟态语言完全不是一回事
 * （圆角、底色、选中态都没法对齐）。设计规范里的「Level 3 模态层」
 * 就是这种：半透明白 + `backdrop-blur-xl` + 顶部描边。
 *
 * ⚠️ **这个组件必须挂在页面根级**（不要放进玻璃卡片里）：
 * 玻璃卡片的 `backdrop-filter` 会创建包含块，把 `position: fixed` 的遮罩
 * 关在卡片内部（只盖住卡片那一块）。
 */
import { computed } from "vue";
import type { AdministrativeDivisionDto } from "@citybuddy/api-client";

const props = defineProps<{
  /** 是否展开 */
  visible: boolean;
  /** 选中的区划编码（v-model） */
  modelValue: string | null;
  /** 区划列表（来自 GET /geo/districts） */
  divisions: AdministrativeDivisionDto[];
  /** 弹层标题 —— 默认「选择常住区域」；发局页传「选择城市和区域」 */
  title?: string;
}>();

const emit = defineEmits<{
  (event: "update:modelValue", value: string | null): void;
  (event: "update:visible", value: boolean): void;
}>();

/** 按城市分组 —— 区划是扁平的，`cityCode` 为空的那项就是城市本身。 */
const grouped = computed(() => {
  const cities = props.divisions.filter((d) => !d.cityCode);
  return cities.map((city) => ({
    city,
    districts: props.divisions.filter((d) => d.cityCode === city.code),
  }));
});

function close() {
  emit("update:visible", false);
}

function pick(code: string) {
  emit("update:modelValue", code);
  close();
}
</script>

<template>
  <view v-if="visible" class="sheet-mask" @click="close">
    <view class="sheet" @click.stop>
      <view class="sheet__handle" />
      <view class="sheet__head">
        <text class="sheet__title">{{ props.title ?? "选择常住区域" }}</text>
        <text class="sheet__close" @click="close">取消</text>
      </view>
      <scroll-view scroll-y class="sheet__body">
        <view
          v-for="group in grouped"
          :key="group.city.code"
          class="sheet__group"
        >
          <text class="sheet__city">{{ group.city.name }}</text>
          <view class="sheet__chips">
            <view
              v-for="district in group.districts"
              :key="district.code"
              class="cb-chip"
              :class="{ 'cb-chip--active': district.code === modelValue }"
              @click="pick(district.code)"
            >
              <text>{{ district.name }}</text>
            </view>
          </view>
        </view>
      </scroll-view>
    </view>
  </view>
</template>

<style scoped lang="scss">
/* ---------- 底部弹层（设计规范的 Level 3 模态层） ---------- */
.sheet-mask {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(19, 27, 46, 0.45);
  display: flex;
  align-items: flex-end;
  z-index: 100;
}

.sheet {
  width: 100%;
  max-height: 70vh;
  background: rgba(255, 255, 255, 0.92);
  backdrop-filter: blur(40rpx);
  -webkit-backdrop-filter: blur(40rpx);
  border-top: 1rpx solid rgba(241, 245, 249, 0.8);
  border-radius: var(--cb-radius-lg) var(--cb-radius-lg) 0 0;
  box-shadow: 0 -20rpx 60rpx rgba(15, 23, 42, 0.06);
  padding-bottom: calc(env(safe-area-inset-bottom, 0px) + var(--cb-space-lg));
  display: flex;
  flex-direction: column;
  /* ⚠️ **不许横向溢出** —— 弹层宽 = 视口宽，任何横向溢出都会把右侧内容推出屏幕 */
  overflow-x: hidden;
}

.sheet__handle {
  width: 64rpx;
  height: 8rpx;
  border-radius: 999rpx;
  background: var(--cb-outline-variant);
  margin: var(--cb-space-md) auto var(--cb-space-sm);
}

.sheet__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 var(--cb-space-lg) var(--cb-space-md);
}

.sheet__title {
  font-size: var(--cb-font-headline-sm);
  font-weight: 600;
  color: var(--cb-on-surface);
}

.sheet__close {
  font-size: var(--cb-font-label-lg);
  color: var(--cb-primary-container);
}

.sheet__body {
  max-height: 52vh;
  padding: 0 var(--cb-space-lg);
  /* ⚠️ **必须 border-box** —— 全局那条 `box-sizing: border-box` 重置
     （`App.vue`）只覆盖 `view / button / text`，
     而 `<scroll-view>` H5 端渲染出的 `uni-scroll-view` 是**自定义元素**
     ⇒ 默认 content-box ⇒ 左右 padding 被**加在**宽度之外：
     实测 375 的弹层被撑到 406px，最右一列区名（杨浦/青浦/临平/钱塘）被切掉。 */
  box-sizing: border-box;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  overflow-x: hidden;
}

.sheet__group {
  margin-bottom: var(--cb-space-lg);
}

.sheet__city {
  display: block;
  font-size: var(--cb-font-label-sm);
  font-weight: 600;
  color: var(--cb-on-surface-variant);
  margin-bottom: var(--cb-space-sm);
}

.sheet__chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--cb-space-sm);
  /* ⚠️ 胶囊行不许比容器宽 —— 容器是弹层内宽，超出就是横向溢出 */
  max-width: 100%;
  min-width: 0;
}

/* ⚠️ **胶囊不许被压扁、也不许撑破容器** —— 名字长的区（如「临平」「钱塘」）
   要么完整显示、要么按容器宽度换行，不能把整行顶出屏幕。 */
.sheet__chips .cb-chip {
  min-width: 0;
  max-width: 100%;
}

.chip__check {
  font-size: 20rpx;
  font-weight: 700;
}
</style>
