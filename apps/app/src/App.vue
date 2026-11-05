<script setup lang="ts">
import { onLaunch } from '@dcloudio/uni-app';
import { useUserStore } from '@/stores/user';

onLaunch(() => {
  // 恢复登录态（token 从本地存储读取）
  useUserStore().restore();
});
</script>

<style>
/* 全局样式：仅放跨页面复用的原子样式 */
page {
  background-color: #f6f7f9;
  font-size: 28rpx;
  color: #1a1a1a;
}
</style>
