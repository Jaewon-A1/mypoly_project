"use client";
// 입력값은 이 탭의 메모리에만 둔다. 브라우저 저장소·쿠키·주소에 넣지 않으며 새로고침하면 사라진다.
import { createContext, type ReactNode, useContext, useMemo, useState } from "react";
import type { Analysis, Review } from "../shared/counsel.ts";
import type { ProfileDraft } from "../shared/find.ts";
import type { CrisisResult } from "../shared/privacy/crisis.ts";

/** 상담 입력과 분석 결과. 탭 메모리에만 있다. */
type Counsel = {
  text: string;
  /** 메인에서 상담 시작을 눌렀는지 */
  requested: boolean;
  crisis: CrisisResult | null;
  analysis: Analysis | null;
  review: Review | null;
  maskedKinds: string[];
  removedKinds: string[];
  calls: number;
};

type FindState = {
  draft: ProfileDraft;
  /** 4단계 확인을 거쳐 추천을 요청했는지 */
  submitted: boolean;
  /** 추가 질문에 답했거나 건너뛴 횟수 */
  rounds: number;
  questionsClosed: boolean;
  /** 답하기 직전의 분류와 확인할 조건 수. 달라진 점을 알리는 데 쓴다. */
  before: Record<string, { group: string; pending: number }> | null;
  /** "더 보기"로 펼친 분류. 상세를 보고 돌아와도 유지한다. */
  expanded: Record<string, boolean>;
  counsel: Counsel;
  /** 지금 결과를 만든 입력 방식 */
  source: "form" | "counsel";
};

const EMPTY: FindState = { draft: {}, submitted: false, rounds: 0, questionsClosed: false, before: null, expanded: {}, source: "form",
  counsel: { text: "", requested: false, crisis: null, analysis: null, review: null, maskedKinds: [], removedKinds: [], calls: 0 },
};

const Context = createContext<{
  state: FindState;
  update: (patch: Partial<FindState>) => void;
  reset: () => void;
} | null>(null);

export function FindProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<FindState>(EMPTY);
  const value = useMemo(
    () => ({
      state,
      update: (patch: Partial<FindState>) => setState((s) => ({ ...s, ...patch })),
      reset: () => setState(EMPTY),
    }),
    [state],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useFind() {
  const value = useContext(Context);
  if (!value) throw new Error("FindProvider가 필요합니다");
  return value;
}
