import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'SANHE 三合跨境内部做图系统',
  description: 'SANHE AI Image Tool Internal System'
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
