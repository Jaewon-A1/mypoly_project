"use client";
// 저장 뒤 화면을 다시 불러오고 결과를 알린다. 성공하면 폼이 사라지는 동작이 있어 한곳에서 맡는다.
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

export const DONE_EVENT = "mypoly:done";

export function Flash() {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const show = (event: Event) => {
      const done = (event as CustomEvent<string>).detail;
      setMessage(done);
      if (done) startTransition(() => router.refresh());
    };
    window.addEventListener(DONE_EVENT, show);
    return () => window.removeEventListener(DONE_EVENT, show);
  }, [router]);

  // 새 값으로 다시 그리는 동안의 입력은 지워지므로 받지 않는다.
  useEffect(() => {
    const main = document.querySelector("main");
    if (main) main.inert = pending;
  }, [pending]);

  return (
    <div id="flash" role="status" style={{ position: "fixed", right: 16, bottom: 16, maxWidth: "min(420px, calc(100vw - 32px))", zIndex: 1 }}>
      {message && <div className="card"><span className="b ok">{pending ? "… 새 내용 불러오는 중" : "✓ 완료"}</span> {pending ? "" : message}</div>}
    </div>
  );
}
