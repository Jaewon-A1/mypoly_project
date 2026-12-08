// 제공자 출력의 자동 검증 (phase-a-plan SR-05~07). 출력을 믿지 않는다.
// 통과는 "원문에서 확인할 수 있는 형태"라는 뜻이며, 뜻이 맞다거나 조건이 모두 뽑혔다는 뜻이 아니다.
import { VALUE_SCHEMAS } from "../../domain/model/policy.ts";
import { type Candidate, type CandidateNode, candidateSchema } from "./provider.ts";
import { locate, type NormalizedDocument, type Span } from "./document.ts";
import { INJECTION, sentences } from "./mock.ts";

export const RULES_VERSION = "checks-1";

export class FormatError extends Error {}

export type Issue = { code: string; detail: string; nodeId?: string; field?: string; quote?: string };

export type Accepted = {
  id: string; parentId: string | null; role: CandidateNode["role"]; type: CandidateNode["type"];
  kind: CandidateNode["kind"]; state: CandidateNode["constraintState"]; value: unknown; summary: string | null;
  spans: Span[]; level: 2 | 3; conflict: boolean;
};

export type Validated = {
  nodes: Accepted[];
  /** 버린 조건과 이유 */
  rejected: Issue[];
  warnings: Issue[];
  /** 조건 같은데 어느 조건에도 연결되지 않은 문장. 초안에 확인 필요 조건으로 남긴다. */
  missing: Span[];
  period: { type: Candidate["period"]["type"]; start: string | null; end: string | null; text: string | null; budgetLimited: boolean };
  benefitText: string | null;
  applyMethod: string | null;
  suspicious: string[];
};

const CUE = /\d\s*세|거주|주민등록|소재|재직|근무|취업|재학|휴학|졸업|학력|소득|자산|가구|무주택|주택|이하|이상|미만|초과|제외|제한|중복|수급|단,|다만|예외|우선/;
const STATE_WORDS: Record<string, RegExp> = {
  not_working: /미취업|무직|취업하지|실업|구직/, working: /재직|근무|취업자|일하고|근로/,
};

const numbers = (value: unknown): number[] =>
  typeof value === "number" ? [value] : Array.isArray(value) ? value.flatMap(numbers) : value && typeof value === "object" ? Object.values(value).flatMap(numbers) : [];

/** 값의 숫자가 인용문에 있는가. "200만 원"처럼 만 단위로 적은 것도 인정한다. */
function written(n: number, text: string): boolean {
  const plain = text.replaceAll(",", "");
  const found = (s: string) => new RegExp(`(?<!\\d)${s}(?!\\d)`).test(plain);
  return found(String(n)) || (n >= 10_000 && n % 10_000 === 0 && found(`${n / 10_000}\\s*만`));
}

export function validate(output: unknown, doc: NormalizedDocument, regions: { code: string; name: string }[]): Validated {
  const parsed = candidateSchema.safeParse(output);
  // 형식 오류의 내용에는 원문이 있을 수 있어 담지 않는다.
  if (!parsed.success) throw new FormatError("출력 형식이 스키마와 다름");
  const candidate = parsed.data;
  checkShape(candidate.nodes);

  const rejected: Issue[] = [];
  const warnings: Issue[] = [];
  // 지시문으로 보이는 문장은 원문 어디에 있든 근거로 쓰지 않는다. 제공자가 알리지 않아도 다시 찾는다.
  const hostile = sentences(Object.entries(doc.fields).map(([name, text]) => ({ name, text }))).filter((s) => INJECTION.test(s.text));
  const tainted = (span: Span) => hostile.some((h) => h.field === span.field && (h.text.includes(span.text) || span.text.includes(h.text)));
  const spansOf = (list: { field: string; text: string }[]) => list.flatMap((q) => {
    const span = locate(doc, q.field, q.text);
    return span && !tainted(span) ? [span] : [];
  });

  const accepted: Accepted[] = [];
  const seen = new Set<string>();
  for (const node of candidate.nodes) {
    if (node.type !== "condition") {
      accepted.push({ id: node.id, parentId: node.parentId, role: node.role, type: node.type, kind: null, state: null, value: null, summary: null, spans: [], level: 2, conflict: false });
      continue;
    }
    const drop = (code: string, detail: string) => rejected.push({ code, detail, nodeId: node.id, field: node.quotes[0]?.field, quote: node.quotes[0]?.text });
    const spans = spansOf(node.quotes);
    if (!spans.length) {
      drop("no_evidence", "원문에서 확인되는 근거가 없음");
      continue;
    }
    if (spans.length < node.quotes.length) warnings.push({ code: "quote_missing", detail: "일부 인용문이 원문에 없어 뺌", nodeId: node.id });
    const cited = spans.map((s) => s.text).join(" ");
    let state = node.constraintState ?? "text_only";
    let value: unknown = null;
    let level: 2 | 3 = 3;
    if (!node.kind) {
      drop("no_kind", "조건 종류 없음");
      continue;
    }
    if (node.uncertainty !== "none") {
      // 모호하거나 상충하면 값으로 확정하지 않는다.
      state = state === "unknown" ? "unknown" : "text_only";
      level = 2;
      warnings.push({ code: node.uncertainty, detail: "불확실해 확인 필요로 둠", nodeId: node.id });
    } else if (state === "specified") {
      let data: unknown;
      try {
        data = JSON.parse(node.valueJson ?? "");
      } catch {
        drop("bad_value", "값을 읽을 수 없음");
        continue;
      }
      const checked = VALUE_SCHEMAS[node.kind].safeParse(data);
      if (!checked.success) {
        drop("bad_value", "값이 허용 범위·형식을 벗어남");
        continue;
      }
      // 기본값은 원문에 있을 필요가 없으므로 받은 값만 본다.
      const unwritten = numbers(data).filter((n) => !written(n, cited));
      if (unwritten.length) {
        drop("number_not_in_quote", "인용문에 없는 숫자");
        continue;
      }
      const codes = (checked.data as { regionCodes?: string[] }).regionCodes ?? [];
      if (codes.some((code) => !regions.some((r) => r.code === code && cited.includes(r.name)))) {
        drop("region_not_in_quote", "인용문에 없는 지역");
        continue;
      }
      const statuses = (checked.data as { employmentStatus?: string[] }).employmentStatus ?? [];
      if (statuses.some((s) => !STATE_WORDS[s]?.test(cited))) {
        level = 2;
        warnings.push({ code: "meaning_check", detail: "상태 값이 인용문의 낱말과 맞는지 확인 필요", nodeId: node.id });
      }
      value = checked.data;
    } else if (state === "none") {
      // "제한 없음"은 원문이 그렇게 말할 때만이다. 언급이 없다는 이유로 만들지 않는다.
      if (!/제한\s*(이\s*)?없|무관|누구나|관계\s*없/.test(cited)) {
        drop("none_not_stated", "제한 없음이 원문에 명시되지 않음");
        continue;
      }
    } else {
      level = 2;
    }
    const key = JSON.stringify([node.parentId, node.role, node.kind, state, value, spans.map((s) => s.text)]);
    if (seen.has(key)) {
      warnings.push({ code: "duplicate", detail: "같은 조건이 두 번 나와 하나만 남김", nodeId: node.id });
      continue;
    }
    seen.add(key);
    accepted.push({ id: node.id, parentId: node.parentId, role: node.role, type: "condition", kind: node.kind, state, value, summary: node.summary, spans, level, conflict: node.uncertainty === "conflicting" });
  }

  markConflicts(accepted, warnings);
  const nodes = prune(accepted, rejected, warnings);

  const covered = nodes.flatMap((n) => n.spans);
  const periodSpans = spansOf(candidate.period.quotes);
  const early = candidate.period.earlyCloseQuote ? spansOf([candidate.period.earlyCloseQuote])[0] : undefined;
  const benefit = spansOf(candidate.benefit);
  const method = spansOf(candidate.applyMethod);
  const other = [...periodSpans, ...(early ? [early] : []), ...benefit, ...method];
  const overlaps = (a: { field: string; text: string }, list: Span[]) => list.some((s) => s.field === a.field && (a.text.includes(s.text) || s.text.includes(a.text)));
  // 제공자가 알린 미연결 문장에 더해, 원문에서 조건 단서가 있는 문장을 직접 찾는다.
  const suspects = [
    ...spansOf(candidate.unmatchedSentences),
    ...spansOf(sentences(Object.entries(doc.fields).map(([name, text]) => ({ name, text }))).filter((s) => CUE.test(s.text))),
  ];
  // 문장의 일부만 조건이 되었으면, 인용한 부분을 뺀 나머지에 단서가 남는지 본다. 남으면 그 문장도 확인 대상이다.
  const accountedFor = (span: Span) => {
    const used = [...covered, ...other].filter((s) => s.field === span.field);
    if (!used.length) return false;
    if (used.some((s) => s.text.includes(span.text))) return true;
    const rest = used.reduce((text, s) => text.replaceAll(s.text, " "), span.text);
    return rest !== span.text && !CUE.test(rest);
  };
  const missing: Span[] = [];
  for (const span of suspects) {
    if (!accountedFor(span) && !overlaps(span, missing)) missing.push(span);
  }
  for (const span of missing) warnings.push({ code: "possibly_missing", detail: "조건에 연결되지 않은 문장", field: span.field, quote: span.text });

  // 날짜는 기간 인용문에서 일(day)이 확인될 때만 쓴다.
  const text = periodSpans.map((s) => s.text).join(" ");
  const dated = (d: string | null) => d !== null && written(Number(d.slice(8)), text.replace(/(\D)0(\d)/g, "$1$2"));
  const fixed = candidate.period.type === "fixed" && dated(candidate.period.start) && dated(candidate.period.end) && candidate.period.start! <= candidate.period.end!;
  if (candidate.period.type === "fixed" && !fixed) warnings.push({ code: "period_unverified", detail: "신청 기간을 원문에서 확인하지 못함" });
  return {
    nodes, rejected, warnings, missing,
    period: {
      type: fixed ? "fixed" : candidate.period.type === "always" && /상시|연중/.test(text) ? "always" : "unknown",
      start: fixed ? candidate.period.start : null, end: fixed ? candidate.period.end : null,
      text: text || null, budgetLimited: early !== undefined,
    },
    benefitText: benefit.map((s) => s.text).join("\n") || null,
    applyMethod: method.map((s) => s.text).join("\n") || null,
    suspicious: [...new Set([...candidate.suspicious, ...hostile.map((h) => h.text.slice(0, 500))])],
  };
}

/** 상위가 없거나 순환하거나 묶음이 아닌 곳에 매달린 출력은 통째로 거절한다. */
function checkShape(nodes: CandidateNode[]) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  if (byId.size !== nodes.length) throw new FormatError("노드 ID 중복");
  for (const node of nodes) {
    const seen = new Set([node.id]);
    for (let at = node.parentId; at !== null; at = byId.get(at)!.parentId) {
      const parent = byId.get(at);
      if (!parent || parent.type === "condition" || parent.role !== node.role) throw new FormatError("조건 묶음 구조 오류");
      if (seen.has(at)) throw new FormatError("조건 묶음 순환");
      seen.add(at);
    }
    if (node.type !== "condition" && !nodes.some((n) => n.parentId === node.id)) throw new FormatError("빈 묶음");
  }
}

/** 같은 묶음(모두 충족)에서 연령 범위가 겹치지 않으면 누구도 맞을 수 없으므로 상충으로 본다. */
function markConflicts(nodes: Accepted[], warnings: Issue[]) {
  const ages = nodes.filter((n) => n.kind === "age" && n.value && n.role === "required");
  for (const a of ages) {
    for (const b of ages) {
      const [x, y] = [a.value as { min?: number; max?: number }, b.value as { min?: number; max?: number }];
      const parent = nodes.find((n) => n.id === a.parentId);
      if (a === b || a.parentId !== b.parentId || parent?.type === "any_of" || (x.min === y.min && x.max === y.max)) continue;
      if (!a.conflict) warnings.push({ code: "conflict", detail: "서로 다른 연령 범위", nodeId: a.id });
      a.conflict = true;
      a.level = 2;
    }
  }
}

/** 조건을 버려 비게 된 묶음을 없앤다. "하나 이상"에서 갈래가 빠지면 자격이 좁아지므로 알린다. */
function prune(nodes: Accepted[], rejected: Issue[], warnings: Issue[]): Accepted[] {
  let kept = nodes;
  for (;;) {
    const empty = kept.filter((n) => n.type !== "condition" && !kept.some((c) => c.parentId === n.id));
    if (!empty.length) break;
    kept = kept.filter((n) => !empty.includes(n));
  }
  if (rejected.length && kept.some((n) => n.type !== "condition")) warnings.push({ code: "group_changed", detail: "버린 조건이 있어 묶음의 뜻을 원문과 대조해야 함" });
  return kept;
}
