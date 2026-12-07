"use client";
// SC-02 빠른 정책 찾기 4단계와 입력 확인·수정 (TK-111, TK-119).
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Choice, FieldInput, NumberInput, RegionSelect } from "../../components/FieldInput.tsx";
import { useFind } from "../../components/FindProvider.tsx";
import { Icon } from "../../components/Icon.tsx";
import { Fold } from "../../components/ui.tsx";
import { GOALS } from "../../domain/config.ts";
import { CATEGORIES } from "../../domain/model/common.ts";
import {
  answer, CATEGORY_SHORT, displayValue, FIELDS, type FieldName, getField, GOAL_LABEL, mark, parseNumber,
  type ProfileDraft, type RegionOption, REQUIRED_FIELDS, REVIEW_FIELDS,
} from "../../shared/find.ts";

const TITLES = ["나이와 사는 곳을 알려 주세요", "지금 어떤 상황이세요?", "무엇에 관심 있으세요?", "이대로 찾아볼까요?"];
type Errors = Partial<Record<"age" | "residenceRegion" | "employmentStatus", string>>;

export function FindFlow({ regions, initialStep }: { regions: RegionOption[]; initialStep: number }) {
  const router = useRouter();
  const { state, update, reset } = useFind();
  const { draft } = state;
  // 필수값이 없으면(새로고침 등) 중간 단계에서 시작하지 않는다.
  const [step, setStep] = useState(() => (REQUIRED_FIELDS.every((f) => getField(draft, f)) ? initialStep : 1));
  const [returning, setReturning] = useState(step < 4 && state.submitted);
  const [ageText, setAgeText] = useState(() => String(getField(draft, "age")?.value ?? ""));
  const [errors, setErrors] = useState<Errors>({});
  const heading = useRef<HTMLHeadingElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const moved = useRef(false);
  const failed = useRef(false);

  useEffect(() => {
    if (moved.current) heading.current?.focus();
  }, [step]);
  useEffect(() => {
    if (!failed.current) return;
    failed.current = false;
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid] input')?.focus();
  }, [errors]);

  const setDraft = (next: ProfileDraft) => update({ draft: next });
  const go = (next: number) => {
    moved.current = true;
    setStep(next);
  };
  const props = (name: FieldName) => ({
    name, draft, regions,
    onValue: (v: unknown) => setDraft(answer(draft, name, v)),
  });
  const optional = (name: FieldName) => (
    <FieldInput key={name} {...props(name)} onStatus={(s) => setDraft(mark(draft, name, s))} />
  );

  function submit() {
    const found: Errors = {};
    let next = draft;
    if (step === 1) {
      const parsed = parseNumber(FIELDS.age as Extract<(typeof FIELDS)["age"], { type: "number" }>, ageText);
      if ("error" in parsed) found.age = parsed.error;
      else next = answer(next, "age", parsed.value);
      if (!getField(draft, "residenceRegion")) found.residenceRegion = "거주 지역을 선택해 주세요";
    }
    if (step === 2 && !getField(draft, "employmentStatus")) found.employmentStatus = "지금 일을 하는지 골라 주세요";
    setErrors(found);
    if (Object.keys(found).length) {
      failed.current = true;
      return;
    }
    update({ draft: next });
    if (step === 4) {
      update({ draft: next, submitted: true, source: "form", rounds: 0, questionsClosed: false, before: null, expanded: {} });
      router.push("/results");
    } else {
      go(returning ? 4 : step + 1);
      setReturning(false);
    }
  }

  const rows = REVIEW_FIELDS.filter(
    ({ name }) =>
      !(name === "workTypes" && getField(draft, "employmentStatus")?.value !== "working") &&
      !(name === "enrollmentLevel" && !getField(draft, "enrollmentLevel")),
  );

  return (
    <div className="page">
      <div className="flex items-center gap-3">
        {step > 1 && (
          <button type="button" className="pill" onClick={() => go(step - 1)}>
            <Icon name="back" size={16} />이전
          </button>
        )}
        <div className="flex-1">
          <p className="hint">{step}/4단계</p>
          <progress max={4} value={step} aria-label={`4단계 중 ${step}단계`} />
        </div>
      </div>
      <h1 ref={heading} tabIndex={-1}>{TITLES[step - 1]}</h1>

      <form ref={form} className="flex flex-col gap-5" noValidate
        onSubmit={(e) => { e.preventDefault(); submit(); }}>
        {step === 1 && (
          <>
            <NumberInput label="만 나이 (필수)" unit="세" text={ageText} onText={setAgeText} error={errors.age} />
            <p className="hint">생일이 지났는지에 따라 달라요.</p>
            <p className="hint">입력한 내용은 저장하지 않아요. 새로고침하거나 창을 닫으면 사라져요.</p>
            <div>
              <RegionSelect regions={regions} label="거주 (필수)" value={getField(draft, "residenceRegion")?.value as string | undefined}
                onChange={(code) => setDraft(answer(draft, "residenceRegion", code))}
                error={errors.residenceRegion} errorId="region-error" />
              {errors.residenceRegion && <p id="region-error" className="field-error">{errors.residenceRegion}</p>}
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <div data-invalid={errors.employmentStatus ? "" : undefined}>
              <FieldInput {...props("employmentStatus")} legend="취업 상태 (필수, 아르바이트 포함)" />
              {errors.employmentStatus && <p className="field-error" role="alert">{errors.employmentStatus}</p>}
            </div>
            {getField(draft, "employmentStatus")?.value === "working" && (
              <FieldInput {...props("workTypes")} legend="근로 형태 (선택, 여러 개)" />
            )}
            <Fold title="더 알려 주기 (선택) — 건너뛰어도 돼요">
              {optional("jobSeeking")}
              {optional("startupPreparing")}
              {optional("enrollmentStatus")}
              {["enrolled", "on_leave", "expected_graduation"].includes(String(getField(draft, "enrollmentStatus")?.value)) &&
                optional("enrollmentLevel")}
              {optional("highestEducation")}
              {optional("housingType")}
              {optional("householdType")}
            </Fold>
          </>
        )}

        {step === 3 && (
          <>
            <fieldset className="border-0 p-0">
              <legend className="mb-2 font-bold">관심 분야 (선택, 여러 개)</legend>
              <div className="flex flex-wrap gap-2">
                {CATEGORIES.map((c) => (
                  <Choice key={c} type="checkbox" name="interests" label={CATEGORY_SHORT[c]}
                    checked={draft.interests?.includes(c) ?? false}
                    onChange={(on) => setDraft({ ...draft, interests: on ? [...(draft.interests ?? []), c] : draft.interests!.filter((x) => x !== c) })} />
                ))}
              </div>
            </fieldset>
            <fieldset className="border-0 p-0">
              <legend className="mb-2 font-bold">필요한 도움 (선택, 여러 개)</legend>
              <div className="flex flex-wrap gap-2">
                {GOALS.map((g) => (
                  <Choice key={g} type="checkbox" name="goals" label={GOAL_LABEL[g]} checked={draft.goals?.includes(g) ?? false}
                    onChange={(on) => setDraft({ ...draft, goals: on ? [...(draft.goals ?? []), g] : draft.goals!.filter((x) => x !== g) })} />
                ))}
              </div>
            </fieldset>
            <Fold title="소득 알려 주기 (선택) — 건너뛰어도 돼요">
              <p className="hint">최근 월평균, 세금 떼기 전 금액이에요. 나 혼자와 가족 전체를 나눠 골라 주세요.</p>
              {optional("personalIncome")}
              {optional("householdIncome")}
            </Fold>
          </>
        )}

        {step === 4 && (
          <>
            <dl className="card">
              {rows.map(({ name, step: at }) => (
                <div key={name} className="flex items-center justify-between gap-3">
                  <dt className="text-text-muted">{FIELDS[name].label}</dt>
                  <dd className="ml-auto flex items-center gap-3 text-right">
                    <strong>{displayValue(name, getField(draft, name), regions)}</strong>
                    <button type="button" className="text-link" aria-label={`${FIELDS[name].label} 수정`}
                      onClick={() => { setReturning(true); go(at); }}>수정</button>
                  </dd>
                </div>
              ))}
              {(
                [
                  ["관심 분야", (draft.interests ?? []).map((c) => CATEGORY_SHORT[c])],
                  ["필요한 도움", (draft.goals ?? []).map((g) => GOAL_LABEL[g])],
                ] as const
              ).map(([label, values]) => (
                <div key={label} className="flex items-center justify-between gap-3">
                  <dt className="text-text-muted">{label}</dt>
                  <dd className="ml-auto flex items-center gap-3 text-right">
                    <strong>{values.join(", ") || "건너뜀"}</strong>
                    <button type="button" className="text-link" aria-label={`${label} 수정`}
                      onClick={() => { setReturning(true); go(3); }}>수정</button>
                  </dd>
                </div>
              ))}
            </dl>
            <p className="hint">입력한 정보는 조건 비교에만 쓰고 저장하지 않아요. 새로고침하면 사라져요.</p>
          </>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          {step === 3 && !returning && <button type="button" className="pill" onClick={() => go(4)}>건너뛰기</button>}
          <button type="submit" className="btn flex-1">
            {step === 4 ? "추천 받기" : returning ? "확인으로 돌아가기" : "다음"}
            <Icon name="arrow" size={16} />
          </button>
        </div>
      </form>
      <button type="button" className="text-link self-center"
        onClick={() => { reset(); setAgeText(""); setErrors({}); setReturning(false); go(1); }}>
        처음부터 다시 (입력 지우기)
      </button>
    </div>
  );
}
