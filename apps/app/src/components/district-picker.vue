<script setup lang="ts">
/**
 * 常住区选择（字段部分）。
 *
 * ⚠️ **只负责「入口」这一个字段**，弹层在页面根级由 `DistrictSheet` 渲染 ——
 * 弹层是 `position: fixed`，而玻璃卡片的 `backdrop-filter` 会**创建包含块**，
 * 把 fixed 的遮罩关在卡片里（遮罩只盖住卡片那一小块）。
 * 放到页面根级就没有这个问题。
 */
import { computed } from "vue";
import type { AdministrativeDivisionDto } from "@citybuddy/api-client";

const props = defineProps<{
  /** 选中的区划编码（v-model） */
  modelValue: string | null;
  /** 区划列表（来自 GET /geo/districts） */
  divisions: AdministrativeDivisionDto[];
  /** 是否可打开（列表没加载出来时置灰） */
  disabled?: boolean;
}>();

const emit = defineEmits<{
  (event: "update:modelValue", value: string | null): void;
  (event: "open"): void;
}>();

/** 选中项的展示名 —— 「上海 · 黄浦」。 */
const selectedName = computed(() => {
  const hit = props.divisions.find((d) => d.code === props.modelValue);
  if (!hit) return "";
  if (!hit.cityCode) return hit.name;
  const city = props.divisions.find((d) => d.code === hit.cityCode);
  return city ? `${city.name} · ${hit.name}` : hit.name;
});
</script>

<template>
  <view
    class="picker__field"
    :class="{ 'picker__field--disabled': disabled }"
    @click="!disabled && emit('open')"
  >
    <view class="picker__label">
      <text class="picker__label-text">常住区域</text>
      <text v-if="selectedName" class="picker__value">{{ selectedName }}</text>
      <text v-else class="picker__placeholder">{{
        disabled ? "加载中…" : "未选择"
      }}</text>
    </view>
    <text class="picker__chevron">›</text>
  </view>
</template>

<style scoped lang="scss">
.picker__field {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18rpx 20rpx;
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container-low);
  border: 1rpx solid var(--cb-outline-variant);
}

.picker__field--disabled {
  opacity: 0.5;
}

.picker__label {
  display: flex;
  align-items: baseline;
  gap: var(--cb-space-sm);
}

.picker__label-text {
  font-size: var(--cb-font-label-lg);
  font-weight: 600;
  color: var(--cb-on-surface);
}

.picker__value {
  font-size: var(--cb-font-body-md);
  color: var(--cb-primary-container);
  font-weight: 600;
}

.picker__placeholder {
  font-size: var(--cb-font-body-md);
  color: var(--cb-outline);
}

.picker__chevron {
  font-size: 34rpx;
  color: var(--cb-outline);
}
</style>
