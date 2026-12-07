"use client";
// 메인의 상담 입력. 글은 탭 메모리에만 두며, 동의하기 전에는 어디에도 보내지 않는다.
import { useRouter } from "next/navigation";
import { useFind } from "../components/FindProvider.tsx";
import { Icon } from "../components/Icon.tsx";
import { StoryInput } from "../components/StoryInput.tsx";

export function ConsultStart() {
  const router = useRouter();
  const { state, update } = useFind();
  return (
    <form className="flex flex-col gap-3" aria-labelledby="consult-title"
      onSubmit={(e) => { e.preventDefault(); update({ counsel: { ...state.counsel, requested: true } }); router.push("/counsel"); }}>
      <h2 id="consult-title" className="sr-only">AI 정책 상담 (가상 분석 체험)</h2>
      <StoryInput value={state.counsel.text} onChange={(text) => update({ counsel: { ...state.counsel, text } })}>
        <button type="submit" className="btn">AI 정책 상담 시작<Icon name="arrow" size={16} /></button>
      </StoryInput>
    </form>
  );
}
