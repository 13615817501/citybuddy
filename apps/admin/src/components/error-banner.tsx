/**
 * 页面顶部的错误提示条（**服务端组件**）。
 *
 * ⚠️ **取数失败不要白屏** —— 展示占位数据 + 一条明确的错误提示，
 * 让运营知道「这些数字不是真的」，而不是以为今天真没数据。
 */
export function ErrorBanner({ message }: { message: string }) {
  return (
    <p
      role="alert"
      className="flex items-center gap-space-sm rounded bg-error-container px-space-lg py-space-md font-label-md text-label-md text-on-error-container"
    >
      <span className="material-symbols-outlined text-[18px]">error</span>
      {message}
    </p>
  );
}
