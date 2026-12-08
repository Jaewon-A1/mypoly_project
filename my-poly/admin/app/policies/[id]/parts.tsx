// 비교 화면의 조각: 원문(근거 강조), 조건 트리, 공개본과 초안의 차이.
import type { ReactElement, ReactNode } from "react";
import type { ConditionRow, PolicyRows } from "../../../../src/server/repositories/rows.ts";
import { CONSTRAINT, KIND, LevelBadge, valueText } from "../../ui.tsx";

/** 원문은 글자로만 보여준다. 근거로 연결된 문장만 강조한다. */
export function highlight(text: string, quotes: string[]): (string | ReactElement)[] {
  let parts: (string | ReactElement)[] = [text];
  for (const quote of [...new Set(quotes)].filter(Boolean)) {
    parts = parts.flatMap((part, i) => {
      if (typeof part !== "string") return [part];
      return part.split(quote).flatMap<string | ReactElement>((piece, j) => (j ? [<mark key={`${i}-${j}-${quote}`}>{quote}</mark>, piece] : [piece]));
    });
  }
  return parts;
}

export function Original({ original, quotes }: { original: Record<string, string> | null; quotes: string[] }) {
  return (
    <section className="card original" aria-labelledby="original" tabIndex={0}>
      <h2 id="original">정책 원문 (가상, 읽기 전용)</h2>
      {!original ? <p role="note"><span className="b warn">! 원문을 확인할 수 없어요</span> 보관된 원문이 없어 조건을 승인할 수 없어요.</p> : (
        <dl>
          {Object.entries(original).map(([field, text]) => (
            <div key={field}><dt>{field}</dt><dd>{highlight(text, quotes)}</dd></div>
          ))}
        </dl>
      )}
      <p className="sub"><mark>표시한 문장</mark>은 조건에 연결된 근거예요. 표시가 없는 문장에 조건이 빠졌는지는 직접 확인해 주세요.</p>
    </section>
  );
}

const inOrder = (a: ConditionRow, b: ConditionRow) => a.position - b.position;

export function Conditions({ content, policyId }: { content: PolicyRows; policyId: string }) {
  const node = (c: ConditionRow): ReactNode => {
    if (c.node_type !== "condition") {
      return (
        <div key={c.node_id}>
          <h3>{c.node_type === "all_of" ? "모두 충족 (AND)" : "하나 이상 충족 (OR)"}</h3>
          <div className="group">{content.conditions.filter((x) => x.parent_node_id === c.node_id).sort(inOrder).map(node)}</div>
        </div>
      );
    }
    const quotes = content.evidence.filter((e) => e.node_id === c.node_id);
    return (
      <div key={c.node_id} className="cond">
        <b>{KIND[c.kind!] ?? c.kind}</b> <LevelBadge level={c.verification_level} />{c.anomaly !== "none" && <> <span className="b err">✕ 판정에 쓰지 않음</span></>}
        <div>{CONSTRAINT[c.constraint_state!]} · <code>{valueText(c)}</code></div>
        {c.original_text && <div>{c.original_text}</div>}
        <div>{quotes.length ? <>근거: {quotes.map((e) => `[${e.source_field}] ${e.quote}`).join(" / ")}</> : <span className="b warn">! 원문 근거 없음</span>}</div>
        <a href={`/policies/${policyId}/conditions/${encodeURIComponent(c.condition_id!)}`}>{KIND[c.kind!]} 조건 검수</a>
      </div>
    );
  };
  const roots = (role: ConditionRow["role"]) => content.conditions.filter((c) => c.role === role && c.parent_node_id === null).sort(inOrder);
  return (
    <>
      <h3>신청 자격 (모두 충족)</h3>
      <div className="group">{roots("required").length ? roots("required").map(node) : <p>등록된 조건이 없어요. 제한이 없다는 뜻이 아니에요.</p>}</div>
      <h3>제외 대상</h3>
      <div className="group">{roots("exclusion").length ? roots("exclusion").map(node) : <p>등록된 제외 조건이 없어요.</p>}</div>
    </>
  );
}

export type Change = { label: string; before: string; after: string };

const FIELDS: [keyof PolicyRows["policy"], string][] = [
  ["title", "정책명"], ["summary", "요약"], ["benefit_text", "지원 내용"], ["apply_method", "신청 방법"],
  ["apply_period_type", "신청 기간 종류"], ["apply_start", "신청 시작일"], ["apply_end", "신청 마감일"], ["eligibility_completeness", "자격 정보 완전성"],
];

/** 사람이 확인할 차이. 검수일·검수자처럼 절차가 채우는 값은 넣지 않는다. */
export function differences(current: PolicyRows, draft: PolicyRows): Change[] {
  const show = (v: unknown) => (v === null || v === "" ? "(없음)" : String(v));
  const changes: Change[] = FIELDS.filter(([key]) => (current.policy[key] ?? null) !== (draft.policy[key] ?? null))
    .map(([key, label]) => ({ label, before: show(current.policy[key]), after: show(draft.policy[key]) }));
  const describe = (content: PolicyRows, c: ConditionRow | undefined) => !c ? "(없음)"
    : `${CONSTRAINT[c.constraint_state!]} ${valueText(c)} · ${c.original_text ?? ""} · 근거: ${content.evidence.filter((e) => e.node_id === c.node_id).map((e) => e.quote).join(" / ") || "없음"} · L${c.verification_level}${c.anomaly !== "none" ? " · 판정 제외" : ""}`;
  const leaves = (content: PolicyRows) => new Map(content.conditions.filter((c) => c.node_type === "condition").map((c) => [c.condition_id!, c]));
  const [before, after] = [leaves(current), leaves(draft)];
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const [a, b] = [describe(current, before.get(id)), describe(draft, after.get(id))];
    if (a !== b) changes.push({ label: `조건: ${KIND[(after.get(id) ?? before.get(id))!.kind!]} (${id})`, before: a, after: b });
  }
  return changes;
}
