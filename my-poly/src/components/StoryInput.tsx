"use client";
// 자유 서술 입력 (AC-10-3, 10-8). 자동 완성과 외부로 보낼 수 있는 맞춤법 검사를 끈다.
import type { ReactNode } from "react";
import { MAX_TEXT } from "../shared/counsel.ts";
import { Icon } from "./Icon.tsx";
import { useHydrated } from "./useHydrated.ts";

const EXAMPLES = ["생활비가 부담돼요", "독립하고 싶어요", "이직을 준비해요", "창업을 꿈꿔요"];

export function StoryInput({ value, onChange, children }: { value: string; onChange: (v: string) => void; children: ReactNode }) {
  const over = value.length - MAX_TEXT;
  const ready = useHydrated();
  return (
    <>
      <div className="consult">
        <p className="badge badge-off"><Icon name="info" size={14} />가상 분석 체험 · 실제 AI가 아니에요</p>
        <label htmlFor="story" className="sr-only">내 상황</label>
        <textarea id="story" rows={3} value={value} placeholder="지금 상황을 편하게 적어 주세요" aria-describedby="story-note"
          autoComplete="off" spellCheck={false} readOnly={!ready} data-gramm="false" onChange={(e) => onChange(e.target.value)} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={over > 0 ? "field-error" : "hint"}>
            {value.length}/{MAX_TEXT}{over > 0 && ` · ${over}자 넘었어요`}
          </span>
          <fieldset disabled={!ready} className="border-0 p-0">{children}</fieldset>
        </div>
      </div>
      <p id="story-note" className="hint text-center">
        이름·연락처·주민등록번호·상세 주소·계좌번호·회사나 학교 이름은 적지 않아도 돼요. 건강·장애·수급 여부를 적지 않아도 추천받을 수 있어요.
        동의하기 전에는 아무것도 보내지 않아요.
      </p>
      <div className="flex flex-wrap justify-center gap-2" role="group" aria-label="고민 예시">
        {EXAMPLES.map((e) => (
          <button key={e} type="button" className="pill pill-warm" onClick={() => onChange(value ? `${value} ${e}` : e)}>{e}</button>
        ))}
      </div>
    </>
  );
}
