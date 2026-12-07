import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { FindProvider } from "../components/FindProvider.tsx";
import { Footer, Header } from "../components/SiteChrome.tsx";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "MyPoly(마이폴리) 체험판", template: "%s · MyPoly 체험판" },
  description: "몰라서 놓치는 정책이 없도록. 예시 데이터로 동작하는 체험판입니다.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <a href="#content" className="skip-link">본문 바로가기</a>
        {/* 가상 데이터만 쓰는 동안 모든 화면에 표시한다. */}
        <aside aria-label="체험판 안내" className="badge-check px-3 py-1 text-center text-[0.8125rem] font-bold">
          예시 데이터 체험판 · 실제 신청 불가 · 실제 개인정보는 넣지 마세요
        </aside>
        <FindProvider>
          <Header />
          <main id="content" tabIndex={-1}>{children}</main>
          <Footer />
        </FindProvider>
      </body>
    </html>
  );
}
