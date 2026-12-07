"use client";
// SC-03·04: 작성 → 안전 확인 → 동의 → 최소화 → 보낼 내용 확인 → 가상 분석.
// 화면에 보여주지 않은 글은 보내지 않는다. 실패하면 보내지 않고 빠른 정책 찾기를 안내한다.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useFind } from "../../components/FindProvider.tsx";
import { HelpButton } from "../../components/Help.tsx";
import { Icon } from "../../components/Icon.tsx";
import { ContactList, HelpNotices, helpsFor, SAFETY_NOTE } from "../../components/Safety.tsx";
import { StoryInput } from "../../components/StoryInput.tsx";
import { StateBox } from "../../components/ui.tsx";
import { CONTACTS, contactsFor } from "../../shared/contacts.ts";
import { type Analysis, MAX_CALLS, mergeWithDraft, NOTICE_VERSION, startReview } from "../../shared/counsel.ts";
import { planRequest } from "../../shared/counselPlan.ts";
import { type ContextAnswer, type CrisisResult, resolveContext } from "../../shared/privacy/crisis.ts";
import { prepareForAi } from "../../shared/privacy/redact.ts";

type Step = "write" | "safety" | "context" | "preview" | "analyzing" | "refused";
type Preview = {
  /** 입력창에 보이는 글. 보낼 때는 이 글과 똑같은 것만 보낸다. */
  text: string;
  /** 처음 만든 글. 맥락 확인에 답한 뒤 고쳤는지 알기 위해 둔다. */
  initial: string;
  maskedKinds: string[];
  removedKinds: string[];
  changed: boolean;
};
const TIMEOUT_MS = 20_000;

const PROBLEMS = {
  empty: "상황이나 고민을 한 줄이라도 적어 주세요. 예: “취업 준비 중인데 월세가 부담돼요”",
  too_long: "글은 2,000자까지예요. 줄인 뒤 다시 눌러 주세요. 글은 자르지 않았어요.",
  check_failed: "보내기 전 검사를 하지 못해 아무것도 보내지 않았어요.",
  nothing_to_send: "민감한 내용과 식별 정보를 빼고 나면 정리할 내용이 없어서 보내지 않았어요.",
  failed: "지금은 상황 정리가 어려워요. 쓰신 내용은 그대로 있어요.",
  invalid: "정리 결과를 확인할 수 없어 사용하지 않았어요. 쓰신 내용은 그대로 있어요.",
  network: "인터넷 연결을 확인해 주세요. 쓰신 내용은 이 화면에 있어요.",
  limit: "이번 상담에서 분석할 수 있는 횟수를 다 썼어요. 선택으로 계속 추천받을 수 있어요.",
} as const;
type Problem = keyof typeof PROBLEMS;

export function Counsel() {
  const router = useRouter();
  const { state, update } = useFind();
  const counsel = state.counsel;
  const [step, setStep] = useState<Step>("write");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [crisis, setCrisis] = useState<CrisisResult | null>(null);
  const [cleared, setCleared] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const request = useRef<AbortController | null>(null);
  const openConsent = useRef(false);
  const [preview, setPreview] = useState<Preview | null>(null);

  const setCounsel = (patch: Partial<typeof counsel>) => update({ counsel: { ...counsel, ...patch } });

  function proceed(next: CrisisResult) {
    setCrisis(next);
    // 다음 화면(빠른 찾기 결과)에도 안내가 남도록 탭 메모리에만 둔다.
    setCounsel({ crisis: next, requested: false });
  }

  function ask() {
    setProblem(null);
    setCleared(false);
    const plan = planRequest(counsel.text);
    if (!("crisis" in plan)) {
      setCrisis(null);
      setProblem(plan.step);
      setCounsel({ requested: false });
      return;
    }
    proceed(plan.crisis);
    if (plan.step === "consent") dialog.current?.showModal();
    else setStep(plan.step);
  }

  // 메인에서 "상담 시작"을 눌러 온 경우 바로 요청한 것으로 본다.
  const askRef = useRef(ask);
  useEffect(() => { askRef.current = ask; });
  useEffect(() => {
    if (!counsel.requested) return;
    const timer = setTimeout(() => askRef.current(), 0);
    return () => clearTimeout(timer);
  }, [counsel.requested]);
  useEffect(() => {
    // 맥락 확인 화면에는 동의 창이 없으므로, 작성 화면으로 돌아온 뒤에 연다.
    if (step === "write" && openConsent.current) {
      openConsent.current = false;
      dialog.current?.showModal();
    } else if (step !== "write") heading.current?.focus();
  }, [step]);
  useEffect(() => () => request.current?.abort(), []);

  function answerContext(answer: ContextAnswer) {
    const next = resolveContext(crisis!, answer);
    proceed(next);
    if (answer === "danger") return setStep("safety");
    setCleared(true);
    // 보낼 내용을 고치다 확인을 받은 경우에는 그 화면으로 돌아간다.
    if (preview) {
      setPreview({ ...preview, initial: preview.text });
      return setStep("preview");
    }
    openConsent.current = true;
    setStep("write");
  }

  const failedCheck = (reason: "failed" | "empty") => setProblem(reason === "empty" ? "nothing_to_send" : "check_failed");

  /** 동의 직후: 보낼 글을 만들어 보여준다. 아직 아무것도 보내지 않는다. */
  function openPreview() {
    dialog.current?.close();
    const prepared = prepareForAi(counsel.text);
    if (!prepared.ok) return failedCheck(prepared.reason);
    setProblem(null);
    setPreview({ ...prepared, initial: prepared.text, changed: false });
    setStep("preview");
  }

  /** 최종 확인: 고친 글도 안전·개인정보 검사를 다시 거친다. */
  function confirmPreview() {
    if (!preview) return;
    setProblem(null);
    const edited = preview.text.trim();
    const plan = planRequest(edited);
    if (!("crisis" in plan)) return setProblem(plan.step);
    if (plan.step !== "consent") {
      if (plan.step === "safety") {
        proceed(plan.crisis);
        return setStep("safety");
      }
      if (!cleared || edited !== preview.initial) {
        setCleared(false);
        proceed(plan.crisis);
        return setStep("context");
      }
    }
    const prepared = prepareForAi(edited);
    if (!prepared.ok) return failedCheck(prepared.reason);
    const maskedKinds = [...new Set([...preview.maskedKinds, ...prepared.maskedKinds])];
    const removedKinds = [...new Set([...preview.removedKinds, ...prepared.removedKinds])];
    // 검사가 글을 더 바꿨으면 바뀐 글을 보여주고 다시 확인받는다.
    if (prepared.text !== edited) return setPreview({ ...preview, text: prepared.text, maskedKinds, removedKinds, changed: true });
    void send(prepared.text, maskedKinds, removedKinds);
  }

  async function send(text: string, maskedKinds: string[], removedKinds: string[]) {
    if (counsel.calls >= MAX_CALLS) {
      setProblem("limit");
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, TIMEOUT_MS);
    setStep("analyzing");
    const calls = counsel.calls + 1;
    setCounsel({ calls });
    const stop = (p: Problem) => { setProblem(p); setPreview(null); setStep("write"); };
    try {
      const res = await fetch("/api/counsel/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consent: true, noticeVersion: NOTICE_VERSION, text, contextCleared: cleared }),
        signal: controller.signal,
      });
      const body = (await res.json()) as { analysis?: Analysis; error?: { code: string } };
      if (controller.signal.aborted) return;
      if (!res.ok || !body.analysis) {
        const code = body.error?.code;
        return stop(code === "AI_INVALID_OUTPUT" ? "invalid" : code === "UNSAFE_INPUT" ? "check_failed" : "failed");
      }
      const analysis = mergeWithDraft(body.analysis, state.draft);
      setCounsel({
        calls, crisis, requested: false, analysis, review: startReview(analysis),
        maskedKinds, removedKinds,
      });
      router.push("/counsel/review");
    } catch {
      if (timedOut) stop("failed");
      else if (!controller.signal.aborted) stop("network");
    } finally {
      clearTimeout(timer);
    }
  }

  const quickFind = <Link className="btn btn-secondary" href="/find">빠른 정책 찾기로 계속하기</Link>;

  if (step === "safety" && crisis) {
    return (
      <div className="page">
        <h1 ref={heading} tabIndex={-1}>먼저 도움받을 수 있는 곳이에요</h1>
        <p>
          {crisis.thirdParty
            ? "주변 분이 위험해 보인다면 함께 아래로 연락해 주세요."
            : "지금 많이 힘드시다면 먼저 이곳에 연락해 주세요. 정책 안내는 그 뒤에도 볼 수 있어요."}
        </p>
        <ContactList contacts={contactsFor(helpsFor(crisis))} />
        <p className="hint">적어 주신 글은 어디에도 보내지 않았고 저장하지 않아요.</p>
        <p className="hint">{SAFETY_NOTE} 이 안내는 전문가 검토 전의 체험용이에요.</p>
        {quickFind}
        <button type="button" className="text-link self-center" onClick={() => setStep("write")}>글 다시 쓰기</button>
      </div>
    );
  }

  if (step === "context" && crisis) {
    return (
      <div className="page">
        <h1 ref={heading} tabIndex={-1}>말씀을 조금 더 확인하고 싶어요</h1>
        <p>지금 스스로를 해치고 싶은 마음이 있거나 위험한 상황인가요?</p>
        <div className="flex flex-col gap-2">
          <button type="button" className="btn" onClick={() => answerContext("danger")}>네, 지금 위험해요</button>
          <button type="button" className="btn btn-secondary" onClick={() => answerContext("not_danger")}>힘들지만 지금 위험하진 않아요</button>
          <button type="button" className="btn btn-secondary" onClick={() => answerContext("not_meant")}>그런 뜻이 아니었어요</button>
        </div>
        <p className="hint">답하기 전에는 글을 보내지 않아요.</p>
        <ContactList contacts={contactsFor(["self_harm"])} />
        <Link className="text-link self-center" href="/find">답하지 않고 빠른 정책 찾기</Link>
      </div>
    );
  }

  if (step === "preview" && preview) {
    return (
      <div className="page">
        <h1 ref={heading} tabIndex={-1}>보내기 전에 확인해 주세요</h1>
        <p className="badge badge-check self-start">가상 분석 환경 · 외부 AI 회사로 보내지 않아요</p>
        {preview.changed && (
          <p role="alert" className="field-error">검사에서 더 가리거나 뺀 내용이 있어요. 바뀐 글을 확인한 뒤 다시 눌러 주세요.</p>
        )}
        {problem && <p role="alert" className="field-error">{PROBLEMS[problem]}</p>}
        <label htmlFor="preview" className="font-bold">아래 글 그대로 보내요. 고칠 수 있어요.</label>
        <textarea id="preview" className="field !py-3" rows={7} value={preview.text} autoComplete="off" spellCheck={false}
          data-gramm="false" aria-describedby="preview-note" onChange={(e) => setPreview({ ...preview, text: e.target.value, changed: false })} />
        <ul id="preview-note" className="hint list-disc pl-5">
          {preview.maskedKinds.length > 0 && <li>전화번호·이메일 같은 식별 정보는 대괄호로 가렸어요.</li>}
          {preview.removedKinds.length > 0 && <li>건강·장애 등 민감한 내용이 담긴 문장은 뺐어요.</li>}
          <li><strong>모두 찾지는 못해요.</strong> 이름, 회사·학교 이름, 알리고 싶지 않은 내용은 직접 지워 주세요.</li>
          <li>보낸 뒤에도 서버에서 한 번 더 검사해요.</li>
        </ul>
        <button type="button" className="btn" onClick={confirmPreview}>이대로 보내기<Icon name="arrow" size={16} /></button>
        <button type="button" className="pill" onClick={() => { setPreview(null); setProblem(null); setStep("write"); }}>취소</button>
        {quickFind}
      </div>
    );
  }

  if (step === "analyzing") {
    return (
      <div className="page">
        <h1 ref={heading} tabIndex={-1}>적어 주신 내용을 정리하고 있어요</h1>
        <div role="status" className="flex flex-col gap-3">
          <p className="hint">가상 분석기가 처리 중이에요.</p>
          <div className="skeleton" aria-hidden="true" />
        </div>
        <button type="button" className="pill self-center" onClick={() => { request.current?.abort(); setPreview(null); setStep("write"); }}>취소</button>
      </div>
    );
  }

  return (
    <div className="page">
      <h1 ref={heading} tabIndex={-1}>지금 상황을 편하게 이야기해 주세요</h1>
      <p className="text-text-muted">정책 이름이나 분야를 몰라도 괜찮아요. 생활, 일, 집, 배우고 싶은 것 무엇이든 좋아요.</p>
      {crisis && <HelpNotices crisis={crisis} />}
      {step === "refused" && (
        <StateBox title="괜찮아요. 선택만으로도 추천받을 수 있어요">
          <p>아무것도 보내지 않았고, 쓰신 글은 이 화면에 있어요.</p>
          {quickFind}
        </StateBox>
      )}
      {problem && (
        <StateBox alert title={PROBLEMS[problem]}>
          {!["empty", "too_long"].includes(problem) && quickFind}
        </StateBox>
      )}
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); setPreview(null); setStep("write"); ask(); }}>
        <StoryInput value={counsel.text} onChange={(text) => { setCounsel({ text }); setCrisis(null); }}>
          <button type="submit" className="btn">AI 분석 요청<Icon name="arrow" size={16} /></button>
        </StoryInput>
      </form>
      <p className="hint text-center">{SAFETY_NOTE}</p>
      <Link className="text-link self-center" href="/find">AI 없이 빠른 정책 찾기</Link>
      <details className="fold">
        <summary><Icon name="chevron" size={16} />도움 연락처 보기</summary>
        <div><ContactList contacts={CONTACTS} /></div>
      </details>

      <dialog ref={dialog} className="sheet" aria-labelledby="consent-title">
        <div className="flex flex-col gap-3">
          <h2 id="consent-title">분석하기 전에 확인해 주세요</h2>
          <HelpButton label="지금 위험해요" className="text-link self-start" />
          <p className="badge badge-check self-start">가상 분석 환경</p>
          <p><strong>지금은 외부 AI 회사로 보내지 않아요.</strong> 마이폴리 서버의 가상 분석기가 처리해요.</p>
          <dl className="flex flex-col gap-2 text-[0.875rem]">
            <div><dt className="font-bold">목적</dt><dd>상황을 정리해 정책 조건 비교에 사용</dd></div>
            <div><dt className="font-bold">보내는 것</dt><dd>민감한 문장을 빼고 전화번호 등을 가린 글</dd></div>
            <div><dt className="font-bold">보내지 않는 것</dt><dd>원문, 가린 정보, 건강·장애·수급 등이 담긴 문장</dd></div>
            <div><dt className="font-bold">보관</dt><dd>저장하거나 기록에 남기지 않아요</dd></div>
          </dl>
          <p className="hint">개인정보와 민감한 내용을 모두 걸러내지 못할 수 있어요. 실제 AI를 연결할 때는 제공사·국가·보관 기간을 알리고 다시 동의를 받아요.</p>
          <button type="button" className="btn" onClick={openPreview}>동의하고 내용 확인하기</button>
          <button type="button" className="btn" onClick={() => { dialog.current?.close(); setStep("refused"); }}>동의 안 함</button>
        </div>
      </dialog>
    </div>
  );
}
