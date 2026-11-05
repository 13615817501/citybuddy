import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'CityBuddy 管理后台',
  description: 'CityBuddy 运营、风控与数据看板',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen bg-neutral-50 text-neutral-900 antialiased">{children}</body>
    </html>
  );
}
