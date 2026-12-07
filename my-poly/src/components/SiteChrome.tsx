"use client";
// 공통 머리글(도움 연락처)과 바닥글(서비스 고지).
import Link from "next/link";
import { useRef } from "react";
import { Icon } from "./Icon.tsx";

// crisis-response-spec 5절의 목록만 쓴다. 109 외에는 부분 확인이며 배포 전에 다시 확인한다 (KI-05, KI-32).
const CONTACTS = [
  { tel: "109", name: "자살예방상담", note: "24시간" },
  { tel: "1577-0199", name: "정신건강 상담", note: "24시간" },
  { tel: "119", name: "구조·구급", note: "지금 위험하다면" },
  { tel: "112", name: "범죄 긴급신고", note: "지금 위험하다면" },
  { tel: "129", name: "긴급 생계·복지 상담", note: "긴급복지 상담 24시간" },
];

export function Header() {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <header className="mx-auto flex w-full max-w-[1080px] items-center justify-between px-5 pt-3 md:px-8">
      <Link href="/" className="text-link text-xl font-extrabold !text-text !no-underline">
        <span>My<span className="text-primary-strong">Poly</span></span>
      </Link>
      <button type="button" className="pill" onClick={() => dialog.current?.showModal()}>도움 연락처</button>
      <dialog ref={dialog} className="sheet" aria-labelledby="help-title">
        <div className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2">
            <h2 id="help-title">먼저 도움받을 수 있는 곳이에요</h2>
            <button type="button" className="pill" onClick={() => dialog.current?.close()} aria-label="닫기">
              <Icon name="close" size={16} />
            </button>
          </div>
          <ul className="flex list-none flex-col gap-2 p-0">
            {CONTACTS.map((c) => (
              <li key={c.tel}>
                <a className="pill w-full !justify-start" href={`tel:${c.tel}`}>
                  <Icon name="phone" size={16} />
                  <strong>{c.tel}</strong> {c.name} · {c.note}
                </a>
              </li>
            ))}
          </ul>
          <p className="hint">2026-12-07에 공식 페이지를 확인했어요. 일부 번호의 안내 원문은 확인 중이에요.</p>
        </div>
      </dialog>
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
