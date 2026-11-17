<script setup lang="ts">
import { onLaunch } from "@dcloudio/uni-app";
import { useUserStore } from "@/stores/user";

onLaunch(() => {
  // 恢复登录态（token 从本地存储读取）
  useUserStore().restore();
});
</script>

<style lang="scss">
/* 设计 token 与原子样式：先 token，后原子 —— 原子要用到 token */
@import "./styles/tokens.scss";
@import "./styles/common.scss";

page {
  /* ⚠️ **不许出现横向滚动条** —— 最外层容器必须裁掉横向溢出。
     来源：设计稿的环境光斑（ambient glow orbs）是「故意往画布外溢出」的，
     但它不能把文档撑宽（那会让整页横向滚动、右侧内容被截断）。 */
  width: 100%;
  max-width: 100%;
  overflow-x: hidden;
  box-sizing: border-box;
  background-color: var(--cb-surface);
  color: var(--cb-on-surface);
  font-size: var(--cb-font-body-md);
  font-family:
    "Plus Jakarta Sans",
    -apple-system,
    BlinkMacSystemFont,
    "PingFang SC",
    "Hiragino Sans GB",
    "Microsoft YaHei",
    sans-serif;
  -webkit-font-smoothing: antialiased;
}

/* #ifdef H5 */
/* H5 端：**文档本身**也不许横向滚动 —— 页面级的 overflow-x 只裁页面，
   文档级的横向滚动条（比如手机浏览器的地址栏缩放后）仍会出现。 */
html,
body {
  width: 100%;
  max-width: 100%;
  overflow-x: hidden;
  box-sizing: border-box;
}
/* #endif */

/* 触控目标不小于 44×44（设计规范） */
view,
button,
text {
  box-sizing: border-box;
}
</style>
