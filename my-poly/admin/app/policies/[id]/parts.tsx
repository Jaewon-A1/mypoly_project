// 비교 화면의 조각: 원문(근거 강조), 조건 트리, 공개본과 초안의 차이.
import type { ReactElement, ReactNode } from "react";
import { quotedIn } from "../../../../src/domain/text.ts";
import type { ConditionRow, PolicyRows } from "../../../../src/server/repositories/rows.ts";
import { CONSTRAINT, GROUP, KIND } from "../../labels.ts";
import { LevelBadge, valueText } from "../../ui.tsx";

/** 근거 문장마다 같은 화면 안에서 이동할 수 있는 이름 */
export const anchor = (quote: string) => `ev-${[...quote].reduce((h, c) => (h * 31 + c.codePointAt(0)!) | 0, 0) >>> 0}`;

/** 원문은 글자로만 보여준다. 근거로 연결된 문장만 강조한다. */
export function highlight(text: string, quotes: string[], used: Set<string>): (string | ReactElement)[] {
  let parts: (string | ReactElement)[] = [text];
  for (const quote of [...new Set(quotes)].filter(Boolean)) {
    parts = parts.flatMap((part, i) => {
      if (typeof part !== "string") return [part];
      return part.split(quote).flatMap<string | ReactElement>((piece, j) => {
        if (!j) return [piece];
        // 같은 문장이 여러 번 나오면 처음 것만 이동 대상으로 한다.
        const id = used.has(quote) ? undefined : anchor(quote);
        used.add(quote);
        return [<mark key={`${i}-${j}-${quote}`} id={id}>{quote}</mark>, piece];
      });
    });
  }
  return parts;
}

export function Original({ original, quotes }: { original: Record<string, string> | null; quotes: string[] }) {
  const used = new Set<string>();
  return (
    <section className="card original" aria-labelledby="original" tabIndex={0}>
      <h2 id="original">정책 원문 (가상, 읽기 전용)</h2>
      {!original ? <p role="note"><span className="b warn">! 원문을 확인할 수 없어요</span> 보관된 원문이 없어 조건을 승인할 수 없어요.</p> : (
        <dl>
          {Object.entries(original).map(([field, text]) => (
            <div key={field}><dt>{field}</dt><dd>{highlight(text, quotes, used)}</dd></div>
          ))}
        </dl>
      )}
      <p className="sub"><mark>표시한 문장</mark>은 조건에 연결된 근거예요. 표시가 없는 문장에 조건이 빠졌는지는 직접 확인해 주세요.</p>
    </section>
  );
}

const inOrder = (a: ConditionRow, b: ConditionRow) => a.position - b.position;

type TreeProps = {
  content: PolicyRows; policyId: string; regions: Record<string, string>; original: Record<string, string> | null;
  /** 초안일 때만 구조를 고치는 조작을 붙인다. */
  tools?: (node: ConditionRow) => ReactNode;
};

export function Conditions({ content, policyId, regions, original, tools }: TreeProps) {
  const node = (c: ConditionRow): ReactNode => {
    if (c.node_type !== "condition") {
      return (
        <div key={c.node_id} className="cond">
          <h3 style={{ marginTop: 0 }}>{GROUP[c.node_type]} <span className="sub">묶음 {c.node_id}</span></h3>
          <div className="group">{content.conditions.filter((x) => x.parent_node_id === c.node_id).sort(inOrder).map(node)}</div>
          {tools?.(c)}
        </div>
      );
    }
    const quotes = content.evidence.filter((e) => e.node_id === c.node_id);
    return (
      <div key={c.node_id} className="cond">
        <b>{KIND[c.kind!] ?? c.kind}</b> <LevelBadge level={c.verification_level} />{c.anomaly !== "none" && <> <span className="b err">✕ 판정에 쓰지 않음</span></>}
        <div><b>{valueText(c, regions)}</b> <span className="sub">{CONSTRAINT[c.constraint_state!]}</span></div>
        {c.original_text && <div>{c.original_text}</div>}
        {quotes.length === 0 ? <div><span className="b warn">! 원문 근거 없음</span></div> : quotes.map((e) => {
          // DB의 원문 변경 감지와 같이 근거가 가리키는 항목에서 찾는다.
          const found = quotedIn(original?.[e.source_field], e.quote);
          return (
            <div key={e.position}>근거: {found ? <a href={`#${anchor(e.quote)}`}>[{e.source_field}] {e.quote}</a> : <>[{e.source_field}] {e.quote} <span className="b err">✕ 원문에 없음</span></>}</div>
          );
        })}
        <a href={`/policies/${policyId}/conditions/${encodeURIComponent(c.condition_id!)}`}>{KIND[c.kind!]} 조건 검수</a>
        {tools?.(c)}
      </div>
    );
  };
  const roots = (role: ConditionRow["role"]) => content.conditions.filter((c) => c.role === role && c.parent_node_id === null).sort(inOrder);
  return (
    <>
      <h3>신청 자격 (모두 충족)</h3>
      <div className="group">{roots("required").length ? roots("required").map(node) : <p>등록된 조건이 없어요. 제한이 없다는 뜻이 아니에요.</p>}</div>
      <h3>제외 대상 (하나라도 해당하면 제외)</h3>
      <div className="group">{roots("exclusion").length ? roots("exclusion").map(node) : <p>등록된 제외 조건이 없어요.</p>}</div>
    </>
  );
}

export type Change = { label: string; kind: "추가" | "삭제" | "변경"; before: string; after: string };

const FIELDS: [keyof PolicyRows["policy"], string][] = [
  ["title", "정책명"], ["summary", "요약"], ["benefit_text", "지원 내용"], ["apply_method", "신청 방법"],
  ["apply_period_type", "신청 기간 종류"], ["apply_start", "신청 시작일"], ["apply_end", "신청 마감일"], ["eligibility_completeness", "자격 정보 완전성"],
];

/** 조건이 어느 묶음 안에 있는지 */
function place(content: PolicyRows, c: ConditionRow): string {
  const chain: string[] = [];
  for (let at = c.parent_node_id; at !== null; ) {
    const parent = content.conditions.find((x) => x.node_id === at)!;
    chain.unshift(GROUP[parent.node_type]!);
    at = parent.parent_node_id;
  }
  return [c.role === "required" ? "신청 자격" : "제외 대상", ...chain].join(" › ");
}

/** 사람이 확인할 차이. 검수일·검수자처럼 절차가 채우는 값은 넣지 않는다. */
export function differences(current: PolicyRows, draft: PolicyRows, regions: Record<string, string>): Change[] {
  const show = (v: unknown) => (v === null || v === "" ? "(없음)" : String(v));
  const changes: Change[] = FIELDS.filter(([key]) => (current.policy[key] ?? null) !== (draft.policy[key] ?? null))
    .map(([key, label]) => ({ label, kind: "변경", before: show(current.policy[key]), after: show(draft.policy[key]) }));
  const describe = (content: PolicyRows, c: ConditionRow) =>
    `${place(content, c)} · ${valueText(c, regions)} · ${c.original_text ?? ""} · 근거: ${content.evidence.filter((e) => e.node_id === c.node_id).map((e) => e.quote).join(" / ") || "없음"} · L${c.verification_level}${c.anomaly !== "none" ? " · 판정 제외" : ""}`;
  const leaves = (content: PolicyRows) => new Map(content.conditions.filter((c) => c.node_type === "condition").map((c) => [c.condition_id!, c]));
  const [before, after] = [leaves(current), leaves(draft)];
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const [x, y] = [before.get(id), after.get(id)];
    const [a, b] = [x ? describe(current, x) : "(없음)", y ? describe(draft, y) : "(삭제)"];
    if (a !== b) changes.push({ label: `조건: ${KIND[(y ?? x)!.kind!]} (${id})`, kind: !x ? "추가" : !y ? "삭제" : "변경", before: a, after: b });
  }
  return changes;
}

export function Differences({ changes }: { changes: Change[] }) {
  if (changes.length === 0) return <p>내용 차이가 없어요.</p>;
  const count = (kind: Change["kind"]) => changes.filter((c) => c.kind === kind).length;
  return (
    <>
      <p>변경 {count("변경")} · 추가 {count("추가")} · <b>삭제 {count("삭제")}</b>{count("삭제") > 0 && " (신청 자격의 범위가 달라질 수 있어요)"}</p>
      <table>
        <thead><tr><th>항목</th><th>공개본</th><th>초안</th></tr></thead>
        <tbody>{changes.map((c) => (
          <tr key={c.label}><td><span className={`b ${c.kind === "삭제" ? "err" : c.kind === "추가" ? "info" : "warn"}`}>{c.kind}</span> {c.label}</td><td>{c.before}</td><td>{c.after}</td></tr>
        ))}</tbody>
      </table>
    </>
  );
}
