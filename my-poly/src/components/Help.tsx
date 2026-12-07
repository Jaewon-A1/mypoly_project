"use client";
// 직접 도움 요청. 위기 탐지·AI·서버 호출·개인정보 입력 없이 바로 연락처에 닿는다.
// 기본은 /help 링크라 자바스크립트가 없어도 동작하고, 있으면 화면을 벗어나지 않고 창을 연다.
import { useId, useRef } from "react";
import { HelpContent } from "./HelpContent.tsx";
import { Icon } from "./Icon.tsx";

export function HelpButton({ label, className = "pill" }: { label: string; className?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  return (
    <>
      <a href="/help" className={className} aria-haspopup="dialog"
        onClick={(e) => { e.preventDefault(); dialog.current?.showModal(); }}>
        {label}
      </a>
      <dialog ref={dialog} className="sheet" aria-labelledby={title}>
        <div className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2">
            <h2 id={title}>지금 바로 도움받을 수 있는 곳</h2>
            <button type="button" className="pill" onClick={() => dialog.current?.close()} aria-label="닫기">
              <Icon name="close" size={16} />
            </button>
          </div>
          <HelpContent />
          <button type="button" className="btn btn-secondary" onClick={() => dialog.current?.close()}>닫고 계속 보기</button>
        </div>
      </dialog>
    </>
  );
}
