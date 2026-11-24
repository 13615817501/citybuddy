import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CityBuddy 管理后台",
  description: "CityBuddy 运营、风控与数据看板",
};

/**
 * 字体与设计稿一致（`docs/design/screens/b-end/*.html` 的 <head>）：
 * Plus Jakarta Sans（正文）+ Material Symbols Outlined（图标字体）。
 *
 * ⚠️ 图标是**字体连字**（`<span class="material-symbols-outlined">dashboard</span>`
 * 渲染成图标）—— 与设计稿同一机制，离线时退化为文字，不阻塞功能。
 */
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN">
      <head>
        <link href="https://fonts.googleapis.com" rel="preconnect" />
        <link
          href="https://fonts.gstatic.com"
          rel="preconnect"
          crossOrigin=""
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200"
          rel="stylesheet"
        />
      </head>
      <body className="bg-background font-body-md text-body-md text-on-surface antialiased">
        {children}
      </body>
    </html>
  );
}
