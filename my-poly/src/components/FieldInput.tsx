"use client";
// 프로필 항목 하나의 입력. 4단계 입력과 추가 질문이 함께 쓴다.
import { useId } from "react";
import { INCOME_BANDS, NON_ANSWERS } from "../domain/options.ts";
import {
  type AnswerStatus, FIELDS, type FieldName, type FieldSpec, type ProfileDraft, getField, type RegionOption,
} from "../shared/find.ts";

type Props = {
  name: FieldName;
  draft: ProfileDraft;
  regions: RegionOption[];
  onValue: (value: unknown) => void;
  onStatus?: ((status: AnswerStatus) => void) | undefined;
  legend?: string;
};

export function Choice({ type, name, label, checked, onChange }: {
  type: "radio" | "checkbox"; name: string; label: string; checked: boolean; onChange: (checked: boolean) => void;
}) {
  return (
    <label className="choice">
      <input type={type} name={name} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="pill">{label}</span>
    </label>
  );
}

export function RegionSelect({ regions, value, onChange, label, error, errorId }: {
  regions: RegionOption[]; value: string | undefined; onChange: (code: string | undefined) => void;
  label: string; error?: string | undefined; errorId?: string;
}) {
  const id = useId();
  const chain: RegionOption[] = [];
  for (let c = value; c; ) {
    const r = regions.find((x) => x.code === c);
    if (!r) break;
    chain.unshift(r);
    c = r.parent ?? undefined;
  }
  const sido = chain[0]?.code ?? "";
  const sigunguList = regions.filter((r) => r.parent === sido);
  const sigungu = chain[1]?.code ?? "";
  const districts = sigungu ? regions.filter((r) => r.parent === sigungu) : [];
  const describe = error ? errorId : undefined;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={`${id}-sido`} className="font-bold">{label} 시·도</label>
      <select id={`${id}-sido`} className="field" value={sido} aria-invalid={!!error} aria-describedby={describe}
        onChange={(e) => onChange(e.target.value || undefined)}>
        <option value="">선택해 주세요</option>
        {regions.filter((r) => r.level === "sido").map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}
      </select>
      {sigunguList.length > 0 && (
        <>
          <label htmlFor={`${id}-sigungu`} className="font-bold">{label} 시·군·구</label>
          <select id={`${id}-sigungu`} className="field" value={sigungu}
            onChange={(e) => onChange(e.target.value || sido)}>
            <option value="">목록에 없거나 모르겠어요 (시·도까지만)</option>
            {sigunguList.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}
          </select>
        </>
      )}
      {districts.length > 0 && (
        <>
          <label htmlFor={`${id}-district`} className="font-bold">{label} 구 (선택)</label>
          <select id={`${id}-district`} className="field" value={chain[2]?.code ?? ""}
            onChange={(e) => onChange(e.target.value || sigungu)}>
            <option value="">건너뛰기</option>
            {districts.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}
          </select>
        </>
      )}
      <p className="hint">체험용이라 일부 지역만 있어요. 공식 행정구역 목록이 아니에요.</p>
    </div>
  );
}

export function FieldInput({ name, draft, regions, onValue, onStatus, legend }: Props) {
  const id = useId();
  const spec: FieldSpec = FIELDS[name];
  const field = getField(draft, name);
  const title = legend ?? spec.label;

  const nonAnswers = onStatus && NON_ANSWERS.map((n) => (
    <Choice key={n.status} type="radio" name={id} label={n.label} checked={field?.status === n.status}
      onChange={() => onStatus(n.status)} />
  ));

  if (spec.type === "region") {
    return <RegionSelect regions={regions} label={title} value={field?.value as string | undefined} onChange={onValue} />;
  }
  if (spec.type === "income") {
    const range = field?.value as { min: number; max: number | null } | undefined;
    const selected =
      field?.status === "unknown" || field?.status === "skipped" ? field.status
      : INCOME_BANDS.find((b) => b.range.min === range?.min && b.range.max === range?.max)?.id ?? "";
    return (
      <div className="flex flex-col gap-2">
        <label htmlFor={id} className="font-bold">{title}</label>
        <select id={id} className="field" value={selected}
          onChange={(e) => {
            const v = e.target.value;
            if (onStatus && (v === "unknown" || v === "skipped")) onStatus(v);
            else onValue(INCOME_BANDS.find((b) => b.id === v)?.range);
          }}>
          <option value="">선택하지 않음</option>
          {INCOME_BANDS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
          {onStatus && NON_ANSWERS.map((n) => <option key={n.status} value={n.status}>{n.label}</option>)}
        </select>
      </div>
    );
  }
  if (spec.type === "number") return null; // 숫자는 검증이 필요해 NumberInput을 쓴다.

  const values = (field?.value ?? []) as unknown[];
  return (
    <fieldset className="flex flex-col gap-2 border-0 p-0">
      <legend className="mb-2 font-bold">{title}</legend>
      <div className="flex flex-wrap gap-2">
        {spec.choices.map((c) =>
          spec.type === "multi" ? (
            <Choice key={String(c.value)} type="checkbox" name={id} label={c.label} checked={values.includes(c.value)}
              onChange={(on) => onValue(on ? [...values, c.value] : values.filter((v) => v !== c.value))} />
          ) : (
            <Choice key={String(c.value)} type="radio" name={id} label={c.label} checked={field?.value === c.value}
              onChange={() => onValue(c.value)} />
          ),
        )}
        {nonAnswers}
      </div>
    </fieldset>
  );
}

export function NumberInput({ label, unit, text, onText, error }: {
  label: string; unit: string; text: string; onText: (t: string) => void; error?: string | undefined;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="font-bold">{label}</label>
      <div className="flex items-center gap-2">
        <input id={id} className="field" inputMode="numeric" autoComplete="off" value={text}
          onChange={(e) => onText(e.target.value)} aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined} />
        <span className="flex-none">{unit}</span>
      </div>
      {error && <p id={`${id}-error`} className="field-error">{error}</p>}
    </div>
  );
}
