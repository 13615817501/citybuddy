/**
 * 「当前路由」—— 用来判断**页面实例被复用**时，链接指向的是不是另一个活动。
 *
 * ## 为什么需要它
 *
 * uni-app **H5** 的 hash 路由在「**同路由不同 query**」时会**复用页面实例**、
 * **不重新触发 `onLoad`**（详见 `openspec/changes/0017-uniapp-same-route-query-reload/`）。
 * 页面因此停在**上一个活动**的内容上（标题、名单、**团长手机号**）。
 *
 * 修法是「**比对当前路由的 id 与已加载的 id**」——
 * 而要比对，就得能**实时**读出「当前路由的 id」。
 *
 * ## ⚠️ 为什么不能直接用 `getCurrentPages()[last].options`
 *
 * 那个 `options` 是**页面创建那一刻**的**快照**：
 * uni-h5 的 `setupPage` 里 `decodedQuery(route.query)` **求值一次就固定了**
 * （`apps/app/node_modules/@dcloudio/uni-h5/dist/uni-h5.es.js`），
 * 之后再改 URL 也不会更新 ⇒
 * **拿它比对，永远比不出「换了活动」** ⇒ 用它当判据 = 缺陷原样保留。
 *
 * ## 各端怎么读
 *
 * | 端       | 实时来源                                              | 理由                                                                                     |
 * | -------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------- |
 * | H5       | `window.location.hash`                                | 浏览器保证：**片段一变就派发 `hashchange`** —— URL 永远是真相                                |
 * | 小程序/App | `getCurrentPages()` 最后一个页面的 `options`            | uni 官方 API；小程序端**不存在**「同路由换 query 复用实例」，快照在那儿不会过期             |
 *
 * ⚠️ **小程序端未验**：本轮复现与验证都在 H5（见 0017 的 tasks 4.1）。
 * 小程序端那条分支**按 uni 官方语义写的，但没有真机/开发者工具验证过**。
 */

/** 一条路由的信息。 */
export interface RouteInfo {
  /** 路由 path（**不含 query**），已归一化 —— 去掉前导的 `#` 与 `/`。 */
  path: string;
  /** query 参数（**只取字符串值**）。 */
  query: Record<string, string>;
}

/**
 * 页面路由 path —— **与 `pages.json` 里的登记保持一致**。
 *
 * ⚠️ **为什么要有这张表**：`currentRoute()` 给回的 `path` 要跟它比对，
 * 才能确认「用户还在这一页上」（跳去别的页面时 URL 也变了）。
 */
export const ROUTE_PATH = {
  /** 活动详情页。 */
  activityDetail: "pages/activity-detail/index",
  /** 评价提交页。 */
  reviewSubmit: "pages/review/submit",
} as const;

/** 归一化路由 path：`#/pages/x/index` ⇒ `pages/x/index`。 */
function normalizePath(path: string): string {
  return path.replace(/^#/, "").replace(/^\//, "");
}

/** 解 query 串：`a=1&b=2` ⇒ `{ a: "1", b: "2" }`。 */
function parseQueryString(raw: string): Record<string, string> {
  const query: Record<string, string> = {};
  if (!raw) return query;
  for (const part of raw.split("&")) {
    if (!part) continue;
    const eq = part.indexOf("=");
    const key = eq >= 0 ? part.slice(0, eq) : part;
    const value = eq >= 0 ? part.slice(eq + 1) : "";
    query[decodeURIComponent(key)] = decodeURIComponent(value);
  }
  return query;
}

/**
 * 页面启动参数 ⇒ query。
 *
 * ⚠️ **只收字符串/数字/布尔** —— 别的类型（对象、数组）不做解释，
 * 直接丢掉（不是本页关心的参数）。
 */
function toQuery(options: unknown): Record<string, string> {
  const query: Record<string, string> = {};
  if (!options || typeof options !== "object") return query;
  for (const [key, value] of Object.entries(
    options as Record<string, unknown>,
  )) {
    if (typeof value === "string") query[key] = value;
    else if (typeof value === "number" || typeof value === "boolean") {
      query[key] = String(value);
    }
  }
  return query;
}

/**
 * 页面实例上**运行时存在、但 uni-app 的类型里没声明**的两个字段。
 *
 * ⚠️ **为什么不用 `any`**：`options` 是 uni 各端在运行时挂上去的
 * （H5 的 `setupPage` 里 `instance2.proxy.options = query`，
 * 小程序端由框架注入），但 `@dcloudio/types` 的 `PageInstance` **没声明它**
 * ⇒ 这里显式补一个结构类型，**不整个对象退化成 `any`**。
 */
type PageInstanceExtras = {
  route?: string;
  options?: unknown;
};

/**
 * 当前路由 —— **实时**的。
 *
 * ⚠️ **H5 走 URL、小程序走页面栈**，靠 `typeof window` 分流：
 * 不用条件编译（`#ifdef H5`）是为了**两端共用同一份可读的逻辑**，
 * 也避免条件编译在 TS 源码里留下「另一端完全不用的分支」。
 * 小程序端**没有 `window`** ⇒ 那条分支自然不会走。
 */
export function currentRoute(): RouteInfo {
  if (typeof window !== "undefined" && window.location) {
    return parseH5Url(window.location.hash, window.location.search);
  }
  const pages = getCurrentPages();
  const current = pages[pages.length - 1] as
    (PageInstanceExtras & { route?: string }) | undefined;
  return {
    path: normalizePath(current?.route ?? ""),
    query: toQuery(current?.options),
  };
}

/**
 * H5：拆 URL。
 *
 * ⚠️ **hash 优先、`search` 兜底** ——
 * `manifest.json` 里 `router.mode = "hash"` ⇒ query 在 `#` 后面
 * （`/#/pages/x/index?id=1`）；但若哪天改成 `history` 模式，
 * query 就跑到 `?` 后面了 ⇒ 两条都读，**别把路由模式写死在代码里**。
 */
function parseH5Url(hash: string, search: string): RouteInfo {
  const raw = hash.replace(/^#/, "");
  const qIndex = raw.indexOf("?");
  const path = qIndex >= 0 ? raw.slice(0, qIndex) : raw;
  const queryString =
    qIndex >= 0 ? raw.slice(qIndex + 1) : search.replace(/^\?/, "");
  return { path: normalizePath(path), query: parseQueryString(queryString) };
}
