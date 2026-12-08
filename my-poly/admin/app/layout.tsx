import type { ReactNode } from "react";

export const metadata = { title: "MyPoly 검수 도구 (골격)", robots: { index: false, follow: false } };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
