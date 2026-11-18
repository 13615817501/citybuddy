<script setup lang="ts">
/**
 * 自定义底部导航（设计稿 C03 的固定底栏）。
 *
 * ⚠️ **为什么不用原生 tabBar**：
 *   ① 微信小程序原生 tabBar 要求 2–5 项，且每项都要对应一个**已注册**的页面 ——
 *      本期只有 1 个真实页面（找局），用不了；
 *   ② 原生 tabBar 的样式不可控（图标要 png、选中态颜色有限）→ 设计稿做不出来。
 *   → 等 `0008b`（广场）与 `0008c`（发起 / 我的）落地、有了 2 个以上真实页面再评估。
 *
 * ⚠️ **尚未上线的入口「置灰」而不是隐藏** ——
 * 隐藏会让用户以为这个产品没有这些功能；置灰是诚实的。
 */
import { computed } from "vue";
import { iconUrl, type IconName } from "@/constants/icons";

/** 导航项。 */
interface TabItem {
  key: string;
  label: string;
  icon: IconName;
  /** 尚未上线的入口：呈现为不可用 */
  disabled: boolean;
}

const props = defineProps<{
  /** 当前所在的页面 */
  current: string;
}>();

const emit = defineEmits<{
  (event: "disabled", label: string): void;
}>();

const items: TabItem[] = [
  { key: "plaza", label: "广场", icon: "exploreOutline", disabled: true },
  {
    key: "discovery",
    label: "AI找局",
    icon: "autoAwesomePrimary",
    disabled: false,
  },
  { key: "create", label: "发起", icon: "addCircle", disabled: true },
  { key: "profile", label: "我的", icon: "person", disabled: true },
];

const currentKey = computed(() => props.current);
</script>

<template>
  <view class="tabbar">
    <view
      v-for="item in items"
      :key="item.key"
      class="tabbar__item"
      :class="{
        'tabbar__item--active': item.key === currentKey,
        'tabbar__item--disabled': item.disabled,
      }"
      @click="item.disabled && emit('disabled', item.label)"
    >
      <image
        class="ic tabbar__icon"
        :src="iconUrl(item.icon)"
        mode="aspectFit"
      />
      <text class="tabbar__label">{{ item.label }}</text>
    </view>
  </view>
</template>

<style scoped>
.tabbar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: space-around;
  height: 108rpx;
  padding-bottom: env(safe-area-inset-bottom, 0px);
  background: var(--cb-surface-container-lowest);
  border-top: 1rpx solid rgba(199, 196, 216, 0.4);
  box-shadow: 0 -8rpx 40rpx rgba(15, 23, 42, 0.05);
}

.tabbar__item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2rpx;
  width: 120rpx;
  height: 84rpx;
}

/* 尚未上线：置灰（不是隐藏） */
.tabbar__item--disabled .tabbar__icon {
  opacity: 0.35;
}

.tabbar__item--disabled .tabbar__label {
  color: var(--cb-on-surface-variant);
  opacity: 0.5;
}

.tabbar__item--active .tabbar__label {
  color: var(--cb-primary);
  font-weight: 600;
}

.tabbar__icon {
  width: 42rpx;
  height: 42rpx;
}

.tabbar__label {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}
</style>
