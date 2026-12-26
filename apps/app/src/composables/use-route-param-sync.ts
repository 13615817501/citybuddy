/**
 * 「URL 里的参数变了 ⇒ 重新加载」—— 跨端。
 *
 * ## 为什么需要它
 *
 * uni-app **H5** 的 hash 路由在「**同路由不同 query**」时会**复用页面实例**、
 * **不重新触发 `onLoad`**（0017 的实测根因）。
 * 于是「**按 URL 取数**」的页面会停在**上一个 URL 对应的内容**上。
 *
 * ## 为什么是「比对 id」而不是「盯生命周期」
 *
 * 缺陷的根源就是「`onLoad` 不再触发」⇒ **不能**把修复寄托在
 * 另一个生命周期事件上（`onShow` 在 H5 与小程序的触发时机不同，
 * 依赖的是 uni 的内部实现 ⇒ **赌实现**）。
 * 「**比对 id**」是**自证的**：只要 id 不一致就重载，与生命周期事件无关。
 *
 * ## 各端怎么发现「变了」
 *
 * | 端         | 信号                                                   | 「当前值」从哪来                    |
 * | ---------- | ------------------------------------------------------ | ----------------------------------- |
 * | H5         | `hashchange` / `popstate`（**浏览器**保证会派发）      | `window.location.hash`（URL 是真相） |
 * | 小程序 / App | `onShow`                                                | `getCurrentPages()` 当前页的 `options` |
 *
 * ⚠️ **小程序端未验** —— 本轮复现与验证都在 H5；
 * 小程序端那条分支按 uni 官方语义写的，**没有真机验证过**（见 0017 的 tasks 4.1）。
 */
import { onMounted, onUnmounted } from "vue";
import type { Ref } from "vue";
import { onShow } from "@dcloudio/uni-app";
import { currentRoute } from "@/utils/current-route";

/** 「路由参数变了」的订阅参数。 */
export interface RouteParamSyncOptions {
  /** 本页的路由 path（与 `pages.json` 一致）。 */
  routePath: string;
  /** URL 里的参数名（如 `id` / `activityId`）。 */
  paramName: string;
  /** 当前**已加载**的值 —— 拿它跟 URL 里的值比对。 */
  loaded: Readonly<Ref<string>>;
  /** 值不一致时的回调（参数 = URL 里的新值）。 */
  onChange: (value: string) => void;
}

/**
 * 订阅「URL 参数变化」。
 *
 * ⚠️ **回调只在「值不一致」时触发**，且**只在本页路由上**触发
 * （用户跳去别的页面时 URL 也变了，但那时重载是错的）。
 *
 * ⚠️ **重复触发无害** —— 比对是幂等的：
 * 第一次回调里同步把 `loaded` 改成新值 ⇒ 第二次进来时值已一致 ⇒ 直接返回。
 */
export function useRouteParamSync(options: RouteParamSyncOptions): void {
  const handler = () => {
    const route = currentRoute();
    // ① 不在本页路由上了（用户已经跳去别的页面）⇒ 不管
    if (route.path !== options.routePath) return;
    const value = route.query[options.paramName] ?? "";
    // ② URL 里的值与已加载的一致 ⇒ 什么都不用做
    if (value === options.loaded.value) return;
    options.onChange(value);
  };

  /**
   * **页面再次显示时对一次账** ——
   * 小程序端没有 hash 路由，这是它唯一的机会；H5 端则是兜底。
   */
  onShow(handler);

  onMounted(() => {
    // #ifdef H5
    /**
     * ⚠️ **`hashchange` 与 `popstate` 都挂上** ——
     * 浏览器前进/后退派发这两个，直接改地址栏 / 点锚点只派发 `hashchange`
     * ⇒ 两条都挂才**不漏**。重复触发**无所谓**（比对是幂等的）。
     */
    window.addEventListener("hashchange", handler);
    window.addEventListener("popstate", handler);
    // #endif
  });

  onUnmounted(() => {
    // #ifdef H5
    window.removeEventListener("hashchange", handler);
    window.removeEventListener("popstate", handler);
    // #endif
  });
}
