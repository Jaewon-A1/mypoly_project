"use client";
// 쓰기 요청 하나. 값은 서버가 다시 검증한다. 실패하면 입력을 남긴 채 이유를 알린다.
import { type FormEvent, type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { DONE_EVENT } from "./Flash.tsx";

type Props = {
  /** 폼의 이름(접근성) */
  label: string;
  /** 서버에 보내는 고정 값 (동작, 대상, 읽은 번호) */
  action: Record<string, unknown>;
  submit: string;
  tone?: "primary" | "danger";
  done?: string;
  /** 값이 바뀌면 입력칸을 서버의 새 값으로 다시 만든다. */
  version?: string | number;
  disabled?: boolean;
  children?: ReactNode;
};

type Notice = { kind: "error" | "conflict" | "expired"; message: string; issues?: string[] };

/** "fields.title" 같은 이름은 { fields: { title } } 로 보낸다. 체크박스는 참·거짓이다. */
function read(form: HTMLFormElement, base: Record<string, unknown>) {
  const body: Record<string, unknown> = structuredClone(base);
  for (const element of Array.from(form.elements)) {
    const input = element as HTMLInputElement;
    if (!input.name || (input.type === "radio" && !input.checked)) continue;
    const path = input.name.split(".");
    const last = path.pop()!;
    let target = body;
    for (const key of path) target = (target[key] ??= {}) as Record<string, unknown>;
    target[last] = input.type === "checkbox" ? input.checked : input.value;
  }
  return body;
}

// 화면이 활성화되기 전의 입력은 값이 섞이거나 주소에 실릴 수 있어 막는다.
const subscribe = () => () => {};

export function ActionForm({ label, action, submit, tone, done = "반영했어요.", version, disabled, children }: Props) {
  const ready = useSyncExternalStore(subscribe, () => true, () => false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [dirty, setDirty] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSending(true);
    setNotice(null);
    window.dispatchEvent(new CustomEvent(DONE_EVENT, { detail: "" }));
    try {
      const response = await fetch("/api/action", {
        method: "POST",
        headers: { "content-type": "application/json", "x-csrf-token": document.querySelector<HTMLMetaElement>('meta[name="mypoly-csrf"]')!.content },
        body: JSON.stringify(read(event.currentTarget, action)),
      });
      if (response.status === 401) return setNotice({ kind: "expired", message: "로그인이 만료됐어요. 저장하지 않았고, 입력한 값은 이 화면에 남아 있어요." });
      const result = (await response.json().catch(() => ({}))) as { message?: string; issues?: string[] };
      if (!response.ok) {
        return setNotice({ kind: response.status === 409 ? "conflict" : "error", message: result.message ?? "처리하지 못했어요.", issues: result.issues });
      }
      setDirty(false);
      window.dispatchEvent(new CustomEvent(DONE_EVENT, { detail: done }));
    } catch {
      setNotice({ kind: "error", message: "서버에 연결하지 못했어요. 저장됐는지 새로 불러와 확인해 주세요." });
    } finally {
      setSending(false);
    }
  }

  return (
    <form aria-label={label} method="post" onSubmit={send} onChange={() => setDirty(true)}>
      <fieldset key={version} disabled={disabled || !ready}>{children}</fieldset>
      {dirty && <p className="sub" style={{ margin: "4px 0" }}>저장하지 않은 변경이 있어요.</p>}
      <button type="submit" className={tone} disabled={disabled || !ready || sending}>{sending ? "처리 중…" : submit}</button>
      <div aria-live="polite">
        {notice && (
          <div className="card alert" role="alert" style={{ marginTop: 8 }}>
            <span className="b err">✕ 반영하지 않았어요</span> {notice.message}
            {notice.issues && <ul>{notice.issues.map((i) => <li key={i}>{i}</li>)}</ul>}
            {notice.kind === "conflict" && (
              <p><button type="button" onClick={() => { setDirty(false); setTimeout(() => window.location.reload(), 0); }}>최신 내용 불러오기</button></p>
            )}
            {notice.kind === "expired" && <p><a href="/login" target="_blank" rel="noopener">새 창에서 다시 로그인</a> 후 이 화면을 새로 불러와 주세요.</p>}
          </div>
        )}
      </div>
    </form>
  );
}
