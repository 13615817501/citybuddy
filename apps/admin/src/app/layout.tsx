import type { Metadata } from "next";
// ⚠️ **字体自托管，不走 Google Fonts CDN** ——
// 设计稿的 <head> 里是 fonts.googleapis.com 的外链，但国内网络访问不到它：
// 图标字体加载失败时，`<span class="material-symbols-outlined">lock</span>`
// 会**把连字原文当文字渲染**（页面上出现一排英文单词），正文也会掉回系统字体。
// fontsource 把 woff2 打进构建产物，离线也能渲染 —— 与 C 端「图标本地化」同一条规矩。
// ⚠️ 引 **full.css**（全轴）而不是默认 index.css（只有 wght 轴）——
// 设计稿 B04 的横幅火焰图标用了 `font-variation-settings: 'FILL' 1`（实心），
// 只带 wght 轴的字体文件里没有 FILL 轴，实心设置会被静默忽略、渲染成空心。
import "@fontsource-variable/material-symbols-outlined/full.css";
import "@fontsource-variable/plus-jakarta-sans";
import "./globals.css";

export const metadata: Metadata = {
  title: "CityBuddy 管理后台",
  description: "CityBuddy 运营、风控与数据看板",
};

/**
 * 字体与设计稿一致：Plus Jakarta Sans（正文）+ Material Symbols Outlined（图标字体）。
 * 图标是**字体连字**（span 里写图标名，字体负责渲染成图形）—— 与设计稿同一机制，
 * 但字体文件来自本地打包，不依赖外部 CDN。
 */
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN">
      <body className="bg-background font-body-md text-body-md text-on-surface antialiased">
        {children}
      </body>
    </html>
  );
}
