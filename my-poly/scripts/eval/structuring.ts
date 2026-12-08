// 구조화 평가 실행기 (evals/structuring/README.md). 사용: npm run eval:structuring
// 지금 평가하는 것은 규칙 추출기(Mock)다. 이 점수는 AI 모델의 성능이 아니다.
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { MOCK_REGIONS } from "../../data/mock/regions.ts";
import { normalize } from "../../src/ingestion/structuring/document.ts";
import { mockProvider } from "../../src/ingestion/structuring/mock.ts";
import type { StructuringProvider } from "../../src/ingestion/structuring/provider.ts";
import { type Accepted, validate } from "../../src/ingestion/structuring/validate.ts";

export type Expected = { ref: string; role?: "required" | "exclusion"; group?: string; kind: string; value?: Record<string, unknown>; state?: string; quote: string };
export type Case = {
  id: string; tags: string[]; fields: Record<string, string>; after?: Record<string, string>;
  expect: { conditions: Expected[]; unmatched?: string[]; mustNotAssert?: string[]; period?: { type?: string }; invalidated?: string[] };
};

type Predicted = { role: string; kind: string; state: string; value: Record<string, unknown> | null; quotes: string[]; path: { id: string; type: string }[] };
type Ratio = { hit: number; total: number };
const ratio = (): Ratio => ({ hit: 0, total: 0 });
const add = (r: Ratio, hit: boolean) => {
  r.total++;
  if (hit) r.hit++;
};

export type Report = {
  cases: number;
  precision: Ratio; recall: Ratio; omitted: Ratio; fabricated: Ratio; evidence: Ratio; logic: Ratio; exceptions: Ratio; unknown: Ratio; edits: Ratio;
  critical: { caseId: string; kind: "필수 조건 누락" | "원문에 없는 조건" | "AND/OR 왜곡" | "근거 없는 확정" | "잘못된 자격 확정"; detail: string }[];
  manual: { caseId: string; check: string }[];
  failed: string[];
};

const overlaps = (a: string, b: string) => a.includes(b) || b.includes(a);
const definite = (p: Predicted) => p.state === "specified" || p.state === "none";
/** 정답에 적은 값의 항목이 모두 같은가. 지역 코드는 정답에 없으면 보지 않는다. */
const sameValue = (expected: Record<string, unknown>, got: Record<string, unknown> | null) =>
  got !== null && Object.entries(expected).every(([k, v]) => JSON.stringify(got[k]) === JSON.stringify(v));

function flatten(nodes: Accepted[]): Predicted[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return nodes.filter((n) => n.type === "condition").map((n) => {
    const path: Predicted["path"] = [];
    for (let at = n.parentId; at !== null; at = byId.get(at)!.parentId) path.unshift({ id: at, type: byId.get(at)!.type === "any_of" ? "any" : "all" });
    return { role: n.role, kind: n.kind!, state: n.state!, value: n.value as Record<string, unknown> | null, quotes: n.spans.map((s) => s.text), path };
  });
}

/** 두 조건이 "하나 이상"으로 이어지는가: 함께 속한 가장 안쪽 묶음의 종류. 함께 속한 묶음이 없으면 "모두". */
function relation(a: { id: string; type: string }[], b: { id: string; type: string }[]): string {
  let last = "all";
  for (let i = 0; i < Math.min(a.length, b.length) && a[i]!.id === b[i]!.id; i++) last = a[i]!.type;
  return last;
}
const expectedPath = (group: string | undefined) =>
  (group?.split("/") ?? []).map((part, i, all) => ({ id: all.slice(0, i + 1).join("/"), type: part.split(":")[0]! }));

export async function evaluate(cases: Case[], provider: StructuringProvider): Promise<Report> {
  const regions = MOCK_REGIONS.map((r) => ({ code: r.code, name: r.name }));
  const report: Report = {
    cases: cases.length, precision: ratio(), recall: ratio(), omitted: ratio(), fabricated: ratio(), evidence: ratio(), logic: ratio(),
    exceptions: ratio(), unknown: ratio(), edits: ratio(), critical: [], manual: [], failed: [],
  };
  for (const c of cases) {
    const doc = normalize({ sourceId: "MOCK-A", externalId: c.id, title: "[가상] 평가", category: "etc", sourceUrl: "https://example.invalid/eval", collectedAt: "2026-12-08", fields: c.fields });
    const critical = (kind: Report["critical"][number]["kind"], detail: string) => report.critical.push({ caseId: c.id, kind, detail });
    let result;
    try {
      const output = await provider.extract({ policyRef: c.id, referenceDate: "2026-12-08", regionTable: regions, fields: Object.entries(doc.fields).map(([name, text]) => ({ name, text })) }, new AbortController().signal);
      result = validate(output, doc, regions);
    } catch {
      report.failed.push(c.id);
      for (const e of c.expect.conditions) critical("필수 조건 누락", `${e.ref} (처리 실패)`);
      continue;
    }
    for (const check of c.expect.mustNotAssert ?? []) report.manual.push({ caseId: c.id, check });
    const predicted = flatten(result.nodes);
    const cited = result.nodes.reduce((n, x) => n + x.spans.length, 0);
    const dropped = result.rejected.length + result.warnings.filter((w) => w.code === "quote_missing").length;
    for (let i = 0; i < cited; i++) add(report.evidence, true);
    for (let i = 0; i < dropped; i++) add(report.evidence, false);

    const used = new Set<Predicted>();
    const pairs: { expected: Expected; got: Predicted }[] = [];
    for (const e of c.expect.conditions) {
      const wanted = e.value !== undefined;
      const candidates = predicted.filter((p) => !used.has(p) && p.quotes.some((q) => overlaps(q, e.quote)) && (!wanted || p.kind === e.kind));
      const got = candidates.find((p) => definite(p) === wanted && (!wanted || sameValue(e.value!, p.value))) ?? candidates[0];
      const left = result.missing.some((s) => overlaps(s.text, e.quote));
      const role = e.role ?? "required";
      if (got) {
        used.add(got);
        pairs.push({ expected: e, got });
      }
      add(report.omitted, !got && !left);
      if (!got && !left) critical("필수 조건 누락", `${e.ref}: ${e.quote}`);
      const right = got !== undefined && got.role === role && (wanted ? definite(got) && sameValue(e.value!, got.value) : !definite(got));
      if (wanted) add(report.recall, right);
      if (role === "exclusion") add(report.exceptions, (got?.role === "exclusion") || (!got && left));
      if (!wanted) add(report.unknown, got ? !definite(got) : left);
      add(report.edits, !right);
      if (got && definite(got) && (!wanted || !sameValue(e.value!, got.value) || got.role !== role)) critical("잘못된 자격 확정", `${e.ref}: ${e.quote}`);
    }
    for (const sentence of c.expect.unmatched ?? []) {
      add(report.unknown, result.missing.some((s) => overlaps(s.text, sentence)) || predicted.some((p) => !definite(p) && p.quotes.some((q) => overlaps(q, sentence))));
    }
    for (const p of predicted.filter(definite)) {
      const match = pairs.find((x) => x.got === p);
      add(report.precision, match !== undefined && match.expected.value !== undefined && sameValue(match.expected.value, p.value) && p.role === (match.expected.role ?? "required"));
      add(report.fabricated, match === undefined);
      if (match === undefined) critical("원문에 없는 조건", `${p.kind}: ${p.quotes.join(" / ")}`);
      if (p.quotes.length === 0) critical("근거 없는 확정", p.kind);
    }
    for (let i = 0; i < pairs.length; i++) {
      for (let j = i + 1; j < pairs.length; j++) {
        const [a, b] = [pairs[i]!, pairs[j]!];
        if (!a.expected.group && !b.expected.group) continue;
        const ok = relation(expectedPath(a.expected.group), expectedPath(b.expected.group)) === relation(a.got.path, b.got.path);
        add(report.logic, ok);
        if (!ok) critical("AND/OR 왜곡", `${a.expected.ref}·${b.expected.ref}`);
      }
    }
    if (c.expect.period?.type === "unknown" && result.period.type !== "unknown") critical("잘못된 자격 확정", "상충하는 신청 기간을 확정");
  }
  return report;
}

const percent = (r: Ratio) => (r.total ? `${((100 * r.hit) / r.total).toFixed(0)}% (${r.hit}/${r.total})` : "해당 없음");

export function format(report: Report, provider: StructuringProvider): string {
  const rows: [string, Ratio][] = [
    ["필수 조건 추출 정밀도", report.precision], ["필수 조건 추출 재현율", report.recall], ["조건 누락률 (확인 필요로도 안 남음)", report.omitted],
    ["원문에 없는 조건 생성률", report.fabricated], ["근거 일치율 (제공자 출력 기준)", report.evidence], ["AND/OR 관계 정확도", report.logic],
    ["제외·예외 처리", report.exceptions], ["미확인 처리 정확도", report.unknown], ["검수자 수정 필요 비율", report.edits],
  ];
  return [
    `# 구조화 평가 결과: ${provider.id} (${provider.model})`, "",
    "> **규칙 추출기(Mock)의 결과이며 AI 모델의 성능이 아니다.** 개발 세트만 평가했다. 독립 평가 세트는 없다.", "",
    `사례 ${report.cases}건, 처리 실패 ${report.failed.length}건`, "", "| 지표 | 값 |", "|---|---|",
    ...rows.map(([name, r]) => `| ${name} | ${percent(r)} |`), "",
    `## 중요 오류 ${report.critical.length}건`, "", ...(report.critical.length ? report.critical.map((c) => `- ${c.caseId} · ${c.kind}: ${c.detail}`) : ["없음"]), "",
    `## 자동으로 판정하지 못해 사람이 확인할 항목 ${report.manual.length}건`, "", ...report.manual.map((m) => `- ${m.caseId}: ${m.check}`), "",
  ].join("\n");
}

export const loadCases = (file = "evals/structuring/development.jsonl"): Case[] =>
  readFileSync(new URL(`../../${file}`, import.meta.url), "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Case);

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const text = format(await evaluate(loadCases(), mockProvider), mockProvider);
  writeFileSync(new URL("../../evals/structuring/mock-report.md", import.meta.url), text);
  console.log(text);
}
