"use client";
// 조건 종류별 입력칸. 서버에는 저장 형식(JSON 문자열) 그대로 보낸다.
import { useState } from "react";
import { describeValue, fieldsFor, type FormState, fromForm, toForm } from "../values.ts";
import { CONSTRAINT, KIND } from "./labels.ts";

type Props = {
  /** 보내는 이름의 앞부분: "condition" 또는 "added" */
  prefix: "condition" | "added";
  kind: string;
  state: string;
  value: unknown;
  regions: Record<string, string>;
  /** 새 조건에서는 종류를 고른다. */
  selectKind?: boolean;
};

export function ConditionValue({ prefix, kind: initialKind, state: initialState, value, regions, selectKind }: Props) {
  const [kind, setKind] = useState(initialKind);
  const [state, setState] = useState(initialState);
  const fields = fieldsFor(kind, regions);
  const initial = toForm(fields, kind === initialKind ? value : null);
  const [form, setForm] = useState<FormState | null>(initial);
  const [advanced, setAdvanced] = useState(initial === null);
  const [json, setJson] = useState(value ? JSON.stringify(value, null, 1) : "");

  const built = state === "none" ? "" : advanced ? json : fromForm(fields, form ?? toForm(fields, null)!);
  const preview = describe();
  function describe(): string {
    try {
      return describeValue(kind, built ? JSON.parse(built) : null, state, regions);
    } catch {
      return "형식이 올바르지 않아요.";
    }
  }

  const set = (key: string, next: string | string[]) => setForm({ ...(form ?? toForm(fields, null)!), [key]: next });
  const current = form ?? toForm(fields, null)!;

  function toggleAdvanced(on: boolean) {
    if (on) setJson(built);
    else {
      let next: FormState | null;
      try {
        next = toForm(fields, json.trim() ? JSON.parse(json) : null);
      } catch {
        return; // 형식이 틀린 채로는 입력칸으로 돌아가지 않는다 (값을 잃지 않는다).
      }
      if (!next) return;
      setForm(next);
    }
    setAdvanced(on);
  }

  return (
    <>
      {selectKind && (
        <label>종류
          <select name={`${prefix}.kind`} value={kind} onChange={(e) => { setKind(e.target.value); setForm(toForm(fieldsFor(e.target.value, regions), null)); setAdvanced(false); setJson(""); }}>
            {Object.entries(KIND).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
        </label>
      )}
      <label>상태
        <select name={`${prefix}.constraintState`} value={state} onChange={(e) => setState(e.target.value)}>
          {Object.entries(CONSTRAINT).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
      </label>
      <input type="hidden" name={`${prefix}.value`} value={built} />
      {state === "none" ? <p className="sub">원문에서 제한이 없음을 확인한 경우예요. 값은 저장하지 않아요. 아직 모르면 ‘정보 없음’을 고르세요.</p> : advanced ? (
        <label>값 (고급: JSON)
          <textarea rows={5} value={json} onChange={(e) => setJson(e.target.value)} />
        </label>
      ) : (
        // 이름 없는 입력칸은 보내지 않는다. 보내는 것은 위의 숨은 값이다.
        <div>
          {fields.map((f) => f.type === "many" ? (
            <fieldset key={f.key}>
              <legend className="sub" style={{ margin: 0 }}>{f.label}</legend>
              <div className="row">
                {Object.entries(f.options).map(([v, t]) => (
                  <label key={v} className="check">
                    <input type="checkbox" checked={(current[f.key] as string[]).includes(v)}
                      onChange={(e) => set(f.key, e.target.checked ? [...(current[f.key] as string[]), v] : (current[f.key] as string[]).filter((x) => x !== v))} /> {t}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : (
            <label key={f.key}>{f.label}
              {f.type === "int" ? (
                <input inputMode="numeric" value={current[f.key] as string} onChange={(e) => set(f.key, e.target.value)} />
              ) : (
                <select value={current[f.key] as string} onChange={(e) => set(f.key, e.target.value)}>
                  {Object.entries(f.type === "flag" ? { "": "지정 안 함", true: "예", false: "아니요" } : f.options).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                </select>
              )}
            </label>
          ))}
        </div>
      )}
      <p aria-live="polite">저장하면: <b>{preview}</b></p>
      {state !== "none" && (
        <label className="check"><input type="checkbox" checked={advanced} onChange={(e) => toggleAdvanced(e.target.checked)} /> 고급(JSON) 편집{initial === null && " · 입력칸으로 옮길 수 없는 값이 있어요"}</label>
      )}
    </>
  );
}
