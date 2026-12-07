"use client";
// 추가 질문 (D-52). 결과를 먼저 보여주고 1~2개씩 묻는다. 규칙으로 고른 고정 문구이며 AI를 쓰지 않는다.
import { useState } from "react";
import { FieldInput, NumberInput } from "../../components/FieldInput.tsx";
import { MAX_ROUNDS, type Question } from "../../domain/questions.ts";
import {
  answer, FIELDS, type FieldName, type FieldSpec, getField, mark, parseNumber, type ProfileDraft, type RegionOption,
} from "../../shared/find.ts";

type Props = {
  questions: Question[];
  draft: ProfileDraft;
  regions: RegionOption[];
  round: number;
  onAnswer: (next: ProfileDraft) => void;
  onClose: () => void;
};

export function QuestionBox({ questions, draft, regions, round, onAnswer, onClose }: Props) {
  const [local, setLocal] = useState<ProfileDraft>(draft);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const names = questions.map((q) => q.field as FieldName);

  function submit() {
    let next = local;
    const found: Record<string, string> = {};
    for (const name of names) {
      const spec: FieldSpec = FIELDS[name];
      if (spec.type !== "number" || !texts[name]?.trim()) continue;
      const parsed = parseNumber(spec, texts[name]);
      if ("error" in parsed) found[name] = parsed.error;
      else next = answer(next, name, parsed.value, "answer");
    }
    setErrors(found);
    if (Object.keys(found).length) return;
    // 답하지 않은 항목은 건너뛴 것으로 기록해 다시 묻지 않는다.
    for (const name of names) if (!getField(next, name)) next = mark(next, name, "skipped");
    onAnswer(next);
  }

  return (
    <section className="card card-question" aria-labelledby="question-title">
      <h2 id="question-title">몇 가지를 더 알면 정확해져요 ({round + 1}/{MAX_ROUNDS})</h2>
      <form className="flex flex-col gap-4" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
        {questions.map((q) => {
          const name = q.field as FieldName;
          const spec: FieldSpec = FIELDS[name];
          return (
            <div key={name} className="flex flex-col gap-2" data-question={name}>
              {spec.type === "number" ? (
                <NumberInput label={q.text} unit={spec.unit} text={texts[name] ?? ""} error={errors[name]}
                  onText={(t) => setTexts((x) => ({ ...x, [name]: t }))} />
              ) : (
                <FieldInput name={name} draft={local} regions={regions} legend={q.text}
                  onValue={(v) => setLocal((d) => answer(d, name, v, "answer"))}
                  onStatus={(s) => setLocal((d) => mark(d, name, s))} />
              )}
              <p className="hint">{q.why}</p>
            </div>
          );
        })}
        <button type="submit" className="btn">답하고 다시 비교하기</button>
      </form>
      <div className="flex flex-wrap gap-4">
        <button type="button" className="text-link"
          onClick={() => onAnswer(names.reduce((d, name) => mark(d, name, "skipped"), draft))}>건너뛰기</button>
        <button type="button" className="text-link" onClick={onClose}>결과만 볼게요</button>
      </div>
    </section>
  );
}
