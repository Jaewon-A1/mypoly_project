"use client";
// AI 정책 상담 입력 영역의 미리보기. 아직 연동하지 않았으며 적은 글은 어디에도 보내거나 저장하지 않는다.
import { useState } from "react";
import { Icon } from "../components/Icon.tsx";

const EXAMPLES = ["생활비가 부담돼요", "독립하고 싶어요", "이직을 준비해요", "창업을 꿈꿔요"];
const MAX = 2000;

export function ConsultPreview() {
  const [text, setText] = useState("");
  const over = text.length - MAX;
  return (
    <section aria-labelledby="consult-title" className="flex flex-col gap-3">
      <h2 id="consult-title" className="sr-only">AI 정책 상담 (준비 중)</h2>
      <div className="consult">
        <p className="badge badge-off"><Icon name="info" size={14} />AI 상담은 준비 중이에요</p>
        <label htmlFor="consult" className="sr-only">내 상황 (미리 적어 보기)</label>
        <textarea id="consult" rows={3} value={text} placeholder="지금 상황을 편하게 적어 주세요" aria-describedby="consult-note"
          onChange={(e) => setText(e.target.value)} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={over > 0 ? "field-error" : "hint"}>
            {text.length}/{MAX}{over > 0 && ` · ${over}자 넘었어요`}
          </span>
          <button type="button" className="btn" disabled>AI 정책 상담 (준비 중)</button>
        </div>
      </div>
      <p id="consult-note" className="hint text-center">지금은 적은 글을 보내거나 저장하지 않아요. 추천은 아래 빠른 정책 찾기로 받을 수 있어요.</p>
      <div className="flex flex-wrap justify-center gap-2" role="group" aria-label="고민 예시">
        {EXAMPLES.map((e) => (
          <button key={e} type="button" className="pill pill-warm" onClick={() => setText((t) => (t ? `${t} ${e}` : e))}>{e}</button>
        ))}
      </div>
    </section>
  );
}
