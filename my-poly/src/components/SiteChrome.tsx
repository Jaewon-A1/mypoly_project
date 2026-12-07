"use client";
// 공통 머리글(직접 도움 요청)과 바닥글(서비스 고지).
import Link from "next/link";
import { usePathname } from "next/navigation";
import { HelpButton } from "./Help.tsx";

export function Header() {
  // 상담 화면에서는 위험을 직접 알리는 말로 바꾼다.
  const counseling = usePathname()?.startsWith("/counsel");
  return (
    <header className="mx-auto flex w-full max-w-[1080px] flex-wrap items-center justify-between gap-2 px-5 pt-3 md:px-8">
      <Link href="/" className="text-link text-xl font-extrabold !text-text !no-underline">
        <span>My<span className="text-primary-strong">Poly</span></span>
      </Link>
      <HelpButton label={counseling ? "지금 위험해요" : "지금 도움이 필요해요"} />
    </header>
  );
}

export function Footer() {
  return (
    <footer className="hint mx-auto w-full max-w-[640px] px-5 pb-8 pt-6 text-center">
      <p>마이폴리는 공식 정책 정보를 바탕으로 나에게 맞는 정책을 안내하는 독립 서비스예요. 정부·지자체의 공식 서비스는 아니에요.</p>
      <p>지금 보이는 정책은 실제가 아닌 예시 데이터예요.</p>
      <nav aria-label="안내" className="flex justify-center gap-4">
        <Link className="text-link" href="/about">서비스 소개</Link>
        <Link className="text-link" href="/privacy">개인정보 안내</Link>
      </nav>
    </footer>
  );
}
