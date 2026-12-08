import { headers } from "next/headers";
import type { ReactNode } from "react";
import { CSRF_HEADER } from "../guard.ts";
import { Flash } from "./Flash.tsx";
import "./globals.css";

export const metadata = { title: "MyPoly 검수 도구", robots: { index: false, follow: false } };

// 입력을 지키려고 화면 이동은 일반 링크를 쓴다(저장하지 않은 변경을 브라우저가 알린다).
const MENU = [["/", "대시보드"], ["/policies", "검수 목록"], ["/history", "변경 이력"], ["/sources", "출처 권한"]] as const;

export default async function Layout({ children }: { children: ReactNode }) {
  const csrf = (await headers()).get(CSRF_HEADER) ?? "";
  return (
    <html lang="ko">
      <head>
        <meta name="mypoly-csrf" content={csrf} />
      </head>
      <body data-app="MYPOLY_ADMIN_ONLY">
        <header>
          <strong>MyPoly 검수 도구</strong>
          <span>역할 reviewer-01 · 출처 권한은 보기 전용</span>
          <a href="/logout">로그아웃</a>
        </header>
        <div className="notice">로컬 전용 내부 도구예요. 모든 정책·원문·출처는 <b>가상</b> 데이터예요.</div>
        <nav aria-label="관리자 메뉴">
          {MENU.map(([href, label]) => <a key={href} href={href}>{label}</a>)}
        </nav>
        <main>
          <Flash />
          {children}
        </main>
      </body>
    </html>
  );
}
