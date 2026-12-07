"use client";
// SC-05 상황 확인·수정 (TK-404). 직접 말한 것, 짐작한 것, 모르는 것을 나눠 보여주고 사용자가 정한다.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Choice, FieldInput, NumberInput } from "../../../components/FieldInput.tsx";
import { useFind } from "../../../components/FindProvider.tsx";
import { Icon } from "../../../components/Icon.tsx";
import { HelpNotices } from "../../../components/Safety.tsx";
import { Fold, StateBox } from "../../../components/ui.tsx";
import { GOALS } from "../../../domain/config.ts";
import { CATEGORIES } from "../../../domain/model/common.ts";
import { confirmReview, type Decision, EXTRACTABLE, type Extractable, type Review } from "../../../shared/counsel.ts";
import {
  answer, CATEGORY_SHORT, displayValue, FIELDS, type FieldSpec, GOAL_LABEL, parseNumber, type RegionOption,
} from "../../../shared/find.ts";

const CORE: Extractable[] = ["age", "residenceRegion", "employmentStatus"];
const KIND_NAME: Record<string, string> = {
  phone: "전화번호", resident_id: "등록번호", email: "이메일", account: "계좌번호", card: "카드번호", address: "상세 주소",
  url: "링크", messenger: "아이디", passport: "여권번호", license: "면허번호", long_number: "긴 번호",
};

function Editor({ field, value, regions, onApply }: {
  field: Extractable; value: unknown; regions: RegionOption[]; onApply: (value: unknown) => void;
}) {
  const spec: FieldSpec = FIELDS[field];
  const [text, setText] = useState(spec.type === "number" && typeof value === "number" ? String(value) : "");
  const [error, setError] = useState<string>();
  if (spec.type === "number") {
    return (
      <div className="flex flex-col gap-2">
        <NumberInput label={spec.label} unit={spec.unit} text={text} onText={setText} error={error} />
        <button type="button" className="pill self-start" onClick={() => {
          const parsed = parseNumber(spec, text);
          if ("error" in parsed) setError(parsed.error);
          else onApply(parsed.value);
        }}>적용</button>
      </div>
    );
  }
  const draft = value === undefined ? {} : answer({}, field, value);
  return <FieldInput name={field} draft={draft} regions={regions} onValue={onApply} />;
}

export function ReviewScreen({ regions }: { regions: RegionOption[] }) {
  const router = useRouter();
  const { state, update } = useFind();
  const { analysis, review, crisis, maskedKinds, removedKinds } = state.counsel;
  const [editing, setEditing] = useState<Extractable | null>(null);

  if (!analysis || !review) {
    return (
      <div className="page">
        <h1>내 상황 확인</h1>
        <StateBox title="정리한 내용이 없어요">
          <p>저장하지 않기 때문에 새로고침하면 사라져요.</p>
          <Link className="btn" href="/counsel">상담 다시 시작</Link>
          <Link className="text-link" href="/find">빠른 정책 찾기</Link>
        </StateBox>
      </div>
    );
  }

  const setReview = (patch: Partial<Review>) => update({ counsel: { ...state.counsel, review: { ...review, ...patch } } });
  const decide = (field: Extractable, decision: Decision | undefined) => {
    const fields = { ...review.fields };
    if (decision) fields[field] = decision;
    else delete fields[field];
    setReview({ fields });
  };
  const show = (field: Extractable, value: unknown) => {
    if (value === undefined) return "비어 있음";
    const shown = displayValue(field, { status: "confirmed", value }, regions);
    const range = value as { min?: number };
    return shown === "직접 입력" && range.min !== undefined ? `월 ${range.min / 10_000}만 원 정도` : shown;
  };

  const facts = analysis.facts.filter((f) => review.fields[f.field]?.choice !== "delete");
  const missing = EXTRACTABLE.filter(
    (f) => !facts.some((x) => x.field === f) && !analysis.conflicts.some((c) => c.field === f),
  );
  const needs = analysis.inferredNeeds.filter((n) => review.needs.includes(n.category) && !review.interests.includes(n.category));

  const editor = (field: Extractable, value: unknown) =>
    editing === field && (
      <Editor field={field} value={value} regions={regions}
        onApply={(v) => {
          decide(field, v === undefined ? { choice: "delete" } : { choice: "edit", value: v });
          // 지역과 여러 개 선택은 고르는 중일 수 있어 열어 둔다.
          if (FIELDS[field].type !== "region" && FIELDS[field].type !== "multi") setEditing(null);
        }} />
    );

  const missingRow = (field: Extractable) => {
    const d = review.fields[field];
    return (
      <li key={field} className="flex flex-col gap-2" data-field={field}>
        <div className="flex items-center justify-between gap-2">
          <span>{FIELDS[field].label}: <strong>{d?.choice === "edit" ? show(field, d.value) : "모름"}</strong></span>
          <button type="button" className="text-link" aria-label={`${FIELDS[field].label} 입력`}
            onClick={() => setEditing(editing === field ? null : field)}>{editing === field ? "닫기" : "입력"}</button>
        </div>
        {editor(field, d?.value)}
      </li>
    );
  };

  return (
    <div className="page page-detail">
      <h1>이렇게 이해했어요</h1>
      <p className="badge badge-check self-start">가상 분석 결과 · 실제 AI가 이해한 것이 아니에요</p>
      {analysis.facts.length + analysis.conflicts.length + analysis.inferredNeeds.length + analysis.interests.length === 0 && (
        <StateBox title="글에서 정리할 내용을 찾지 못했어요">
          <p>맞는 정책이 없다는 뜻이 아니에요. 아래에서 직접 알려 주세요.</p>
        </StateBox>
      )}
      {crisis && <HelpNotices crisis={crisis} />}
      {(maskedKinds.length > 0 || removedKinds.length > 0) && (
        <p className="hint" data-testid="minimized">
          {maskedKinds.length > 0 && `보내기 전에 가렸어요: ${maskedKinds.map((k) => KIND_NAME[k] ?? k).join(", ")}. `}
          {removedKinds.length > 0 && "건강·장애 등 민감한 내용이 담긴 문장은 보내지 않았어요. 필요한 정책이 있으면 목적을 알리고 따로 물어볼게요."}
        </p>
      )}

      <section className="card" aria-labelledby="facts-title">
        <h2 id="facts-title">알려 주신 것</h2>
        {facts.length === 0 && <p className="hint">직접 말한 사실은 찾지 못했어요. 아래에서 채울 수 있어요.</p>}
        <ul className="flex list-none flex-col gap-4 p-0">
          {facts.map((fact) => {
            const d = review.fields[fact.field];
            const value = d?.choice === "edit" || d?.choice === "accept" ? d.value : fact.value;
            const waiting = fact.needsConfirmation && !d;
            return (
              <li key={fact.field} className="flex flex-col gap-1" data-field={fact.field}>
                <p>{FIELDS[fact.field].label}: <strong>{show(fact.field, value)}</strong></p>
                <p className="hint">{d?.choice === "edit" ? "직접 수정함" : `말씀하신 “${fact.quote}”에서`}</p>
                {waiting && (
                  <p className="badge badge-check self-start">
                    {fact.field === "age" ? "만 나이가 맞는지 확인해 주세요" : "세금 떼기 전 월평균이 맞는지 확인해 주세요"}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {waiting && (
                    <button type="button" className="pill" aria-label={`${FIELDS[fact.field].label} 맞아요`}
                      onClick={() => decide(fact.field, { choice: "accept", value: fact.value })}>맞아요</button>
                  )}
                  <button type="button" className="pill" aria-label={`${FIELDS[fact.field].label} 수정`}
                    onClick={() => setEditing(editing === fact.field ? null : fact.field)}>수정</button>
                  <button type="button" className="pill" aria-label={`${FIELDS[fact.field].label} 삭제`}
                    onClick={() => decide(fact.field, { choice: "delete" })}>삭제</button>
                </div>
                {editor(fact.field, value)}
              </li>
            );
          })}
        </ul>
      </section>

      {analysis.conflicts.length > 0 && (
        <section className="card card-question" aria-labelledby="conflict-title">
          <h2 id="conflict-title">어느 쪽이 맞나요?</h2>
          {analysis.conflicts.map((c) => (
            <fieldset key={c.field} className="border-0 p-0" data-field={c.field}>
              <legend className="mb-2 font-bold">{FIELDS[c.field].label}</legend>
              <div className="flex flex-wrap gap-2">
                {c.options.map((o) => (
                  <Choice key={String(o.value)} type="radio" name={`conflict-${c.field}`} label={`${show(c.field, o.value)} (“${o.quote}”)`}
                    checked={JSON.stringify(review.fields[c.field]?.value) === JSON.stringify(o.value)}
                    onChange={() => decide(c.field, { choice: "accept", value: o.value })} />
                ))}
              </div>
              <p className="hint">고르지 않으면 확인되지 않은 것으로 두고 넘어가요.</p>
            </fieldset>
          ))}
        </section>
      )}

      {needs.length > 0 && (
        <section className="card" style={{ background: "var(--color-accent-warm)" }} aria-labelledby="needs-title">
          <h2 id="needs-title">이런 도움도 필요할 수 있어요 (AI 짐작)</h2>
          <p className="hint">짐작은 자격 판단에 쓰지 않아요.</p>
          <ul className="flex list-none flex-col gap-3 p-0">
            {needs.map((n) => (
              <li key={n.category} className="flex flex-wrap items-center justify-between gap-2" data-need={n.category}>
                <span><strong>{CATEGORY_SHORT[n.category]}</strong>{n.quote && <span className="hint"> “{n.quote}”에서</span>}</span>
                <span className="flex gap-2">
                  <button type="button" className="pill" aria-label={`${CATEGORY_SHORT[n.category]} 맞아요`}
                    onClick={() => setReview({ interests: [...review.interests, n.category] })}>맞아요</button>
                  <button type="button" className="pill" aria-label={`${CATEGORY_SHORT[n.category]} 빼기`}
                    onClick={() => setReview({ needs: review.needs.filter((c) => c !== n.category) })}>빼기</button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card" aria-labelledby="interest-title">
        <h2 id="interest-title">관심 분야와 필요한 도움</h2>
        <fieldset className="border-0 p-0">
          <legend className="mb-2">관심 분야</legend>
          <div className="flex flex-wrap gap-2">
            {CATEGORIES.map((c) => (
              <Choice key={c} type="checkbox" name="interests" label={CATEGORY_SHORT[c]} checked={review.interests.includes(c)}
                onChange={(on) => setReview({ interests: on ? [...review.interests, c] : review.interests.filter((x) => x !== c) })} />
            ))}
          </div>
        </fieldset>
        <fieldset className="border-0 p-0">
          <legend className="mb-2">필요한 도움</legend>
          <div className="flex flex-wrap gap-2">
            {GOALS.map((g) => (
              <Choice key={g} type="checkbox" name="goals" label={GOAL_LABEL[g]} checked={review.goals.includes(g)}
                onChange={(on) => setReview({ goals: on ? [...review.goals, g] : review.goals.filter((x) => x !== g) })} />
            ))}
          </div>
        </fieldset>
      </section>

      <section className="card" aria-labelledby="missing-title">
        <h2 id="missing-title">아직 몰라요</h2>
        <p className="hint">채우지 않아도 추천받을 수 있어요.</p>
        <ul className="flex list-none flex-col gap-2 p-0">{missing.filter((f) => CORE.includes(f)).map(missingRow)}</ul>
        <Fold title="더 알려 주기 (선택)">
          <ul className="flex list-none flex-col gap-2 p-0">{missing.filter((f) => !CORE.includes(f)).map(missingRow)}</ul>
        </Fold>
      </section>

      <button type="button" className="btn" onClick={() => {
        update({
          draft: confirmReview(state.draft, analysis, review),
          submitted: true, source: "counsel", rounds: 0, questionsClosed: false, before: null, expanded: {},
        });
        router.push("/results");
      }}>
        이대로 추천 받기<Icon name="arrow" size={16} />
      </button>
      <p className="hint text-center">위 내용을 확인한 정보로 사용해요. 확인이 필요하다고 표시한 값은 “맞아요”를 눌러야 사용해요.</p>
      <div className="flex flex-wrap justify-center gap-4">
        <Link className="text-link" href="/counsel">글 다시 쓰기</Link>
        <button type="button" className="text-link" onClick={() => {
          update({ counsel: { ...state.counsel, analysis: null, review: null, requested: false } });
          router.push("/find");
        }}>동의 철회하고 직접 입력</button>
      </div>
    </div>
  );
}
