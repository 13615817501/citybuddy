/**
 * 微信授权凭证（`wx.login` 的 code）。
 *
 * **本机没配 `WECHAT_APP_ID` / `WECHAT_APP_SECRET`** → 真授权必然 503，
 * 所以本地演示走**开发固定码**：后端在非生产环境放行「以 `WECHAT_DEV_CODE` 开头的码」，
 * 并把同一个码**恒定**映射到同一个账号（这样「回访登录」成立）。
 *
 * ⚠️ **开发码不是安全边界**：真正的边界在后端 ——
 * `NODE_ENV=production` 时后端**完全忽略** `WECHAT_DEV_CODE`。
 * 前端这边也在生产环境禁用（`VITE_APP_ENV !== 'production'` 才启用）。
 *
 * ⚠️ **后缀要固定**：同一个安装每次拿同一个码 → 同一个账号。
 * 每次随机的话，每次启动都是新账号，「回访登录」与「偏好保存」都失去意义。
 */
const DEV_SUFFIX_KEY = "cb_dev_code_suffix";

/** 生产环境判定 —— 与后端的 `NODE_ENV === 'production'` 对齐。 */
export function isProduction(): boolean {
  return import.meta.env.VITE_APP_ENV === "production";
}

/** 开发固定码 + 安装内固定的后缀。 */
export function devAuthCode(): string {
  if (isProduction()) {
    throw new Error("当前环境无法获取微信授权凭证");
  }
  const base = import.meta.env.VITE_WECHAT_DEV_CODE;
  if (!base) {
    throw new Error("未配置 VITE_WECHAT_DEV_CODE（本地演示需要）");
  }
  let suffix = uni.getStorageSync(DEV_SUFFIX_KEY) as string | undefined;
  if (!suffix) {
    suffix = Math.random().toString(36).slice(2, 10);
    uni.setStorageSync(DEV_SUFFIX_KEY, suffix);
  }
  return `${base}-${suffix}`;
}

/**
 * 拿微信授权凭证。
 *
 * 小程序端优先 `uni.login`；H5 端没有这个 provider（编译期就剔除了），
 * 直接走开发码。
 */
export async function getWechatAuthCode(): Promise<string> {
  // #ifdef MP-WEIXIN
  try {
    const result = await uni.login({ provider: "weixin" });
    if (result.code) return result.code;
  } catch {
    // 拿不到就落到开发码
  }
  // #endif
  return devAuthCode();
}
