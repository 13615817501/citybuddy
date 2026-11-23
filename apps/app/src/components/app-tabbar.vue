<script setup lang="ts">
/**
 * 自定义底部导航（设计稿 C03 的固定底栏）。
 *
 * ⚠️ **为什么不用原生 tabBar**：
 *   ① 微信小程序原生 tabBar 要求 2–5 项，且每项都要对应一个**已注册**的页面 ——
 *      `0008b` 落地后有了 2 个真实页面（广场 / 找局），
 *      但「发起 / 我的」还**没有**页面（归 `0008c`）→
 *      **4 项里有 2 项没有对应页面，原生 tabBar 仍然用不了**；
 *   ② 原生 tabBar 的样式不可控（图标要 png、选中态颜色有限）→ 设计稿做不出来。
 *   → 等 `0008c` 落地（四项都有页面）再评估。
 *
 * ⚠️ **尚未上线的入口「置灰」而不是隐藏** ——
 * 隐藏会让用户以为这个产品没有这些功能；置灰是诚实的。
 *
 * ⚠️ **组件里不放跳转逻辑** —— 组件不该知道有哪些页面。
 * 可点击的入口发 `navigate` 事件，由页面决定跳哪儿。
 */
import { computed } from "vue";
import { iconUrl, type IconName } from "@/constants/icons";

/** 导航项。 */
interface TabItem {
  key: string;
  label: string;
  icon: IconName;
  /** 当前项的图标（**颜色烤进文件**，选中态要另存一份） */
  iconActive?: IconName;
  /** 尚未上线的入口：呈现为不可用 */
  disabled: boolean;
}

const props = defineProps<{
  /** 当前所在的页面 */
  current: string;
}>();

const emit = defineEmits<{
  /** 尚未上线的入口被点了 */
  (event: "disabled", label: string): void;
  /** 已上线的入口被点了（`key` 是入口的标识） */
  (event: "navigate", key: string): void;
}>();

const items: TabItem[] = [
  {
    key: "plaza",
    label: "广场",
    icon: "exploreOutline",
    iconActive: "exploreOutlinePrimary",
    disabled: false,
  },
  {
    key: "discovery",
    label: "AI找局",
    // ⚠️ 两个态**同款同尺寸，只差颜色**（灰实心 ↔ 主色实心）。
    //   之前只挂实心主色版 → 切到广场后星星**还是亮的**，两项同时高亮；
    //   中途试过"非当前用空心"，结果切 tab 时星星看着变形缩了一圈 → 已否掉。
    icon: "autoAwesomeMuted",
    iconActive: "autoAwesomePrimary",
    disabled: false,
  },
  { key: "create", label: "发起", icon: "addCircle", disabled: false },
  // ⚠️ 「我的」仍置灰 —— 个人中心归 `0008c-2`。
  // ⚠️ **别把两个一起放开** —— 两个都放开但只有一个有页面，
  // 点「我的」就会跳到空白页（`0008b` 的「别留看起来能点、其实没反应的控件」）。
  { key: "profile", label: "我的", icon: "person", disabled: true },
];

const currentKey = computed(() => props.current);

function onItemClick(item: TabItem) {
  if (item.disabled) {
    emit("disabled", item.label);
    return;
  }
  emit("navigate", item.key);
}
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
      @click="onItemClick(item)"
    >
      <image
        class="ic tabbar__icon"
        :src="
          iconUrl(
            item.key === currentKey && item.iconActive
              ? item.iconActive
              : item.icon,
          )
        "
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
