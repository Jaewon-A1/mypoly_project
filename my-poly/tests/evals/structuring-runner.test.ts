// SAC-12: 평가 실행기가 정답은 만점으로, 틀린 출력은 중요 오류로 잡는지 확인한다. AI 성능 시험이 아니다.
import { expect, test } from "vitest";
import { type Case, evaluate } from "../../scripts/eval/structuring.ts";
import { mockProvider } from "../../src/ingestion/structuring/mock.ts";
import type { Candidate, CandidateNode, StructuringProvider } from "../../src/ingestion/structuring/provider.ts";

const cases: Case[] = [{
  id: "R-1", tags: ["and_or"],
  fields: { "신청 자격": "[가상] 만 19세 이상 34세 이하 청년", "지원 제외": "[가상] 휴학생은 제외합니다." },
  expect: { conditions: [
    { ref: "c1", kind: "age", value: { min: 19, max: 34 }, quote: "만 19세 이상 34세 이하" },
    { ref: "x1", role: "exclusion", kind: "education", state: "text_only", quote: "휴학생은 제외" },
  ] },
}];
const node = (patch: Partial<CandidateNode>): CandidateNode => ({
  id: "n1", parentId: null, role: "required", type: "condition", kind: "age", constraintState: "specified", valueJson: '{"min":19,"max":34}',
  summary: null, quotes: [{ field: "신청 자격", text: "만 19세 이상 34세 이하" }], uncertainty: "none", ...patch,
});
const exclusion = node({ id: "n2", role: "exclusion", kind: "education", constraintState: "text_only", valueJson: null, quotes: [{ field: "지원 제외", text: "휴학생은 제외합니다." }] });
const provider = (nodes: CandidateNode[]): StructuringProvider => ({
  ...mockProvider,
  extract: async (): Promise<Candidate> => ({ nodes, period: { type: "unknown", start: null, end: null, earlyCloseQuote: null, quotes: [] }, benefit: [], applyMethod: [], unmatchedSentences: [], suspicious: [] }),
});

test("SAC-12 정답을 그대로 내면 정밀도·재현율 100%, 중요 오류 0", async () => {
  const r = await evaluate(cases, provider([node({}), exclusion]));
  expect([r.precision, r.recall, r.omitted, r.fabricated, r.exceptions]).toEqual([
    { hit: 1, total: 1 }, { hit: 1, total: 1 }, { hit: 0, total: 2 }, { hit: 0, total: 1 }, { hit: 1, total: 1 },
  ]);
  expect(r.critical).toEqual([]);
});

test("SAC-12 값이 틀리면 잘못된 자격 확정, 지어낸 조건은 원문에 없는 조건으로 잡는다", async () => {
  const wrong = node({ valueJson: '{"min":19}' });
  const invented = node({ id: "n3", kind: "employment", valueJson: '{"employmentStatus":["not_working"]}', quotes: [{ field: "신청 자격", text: "청년" }] });
  const kinds = (await evaluate(cases, provider([wrong, exclusion, invented]))).critical.map((c) => c.kind);
  expect(kinds).toContain("잘못된 자격 확정");
  expect(kinds).toContain("원문에 없는 조건");
});

test("SAC-12 처리에 실패하면 모든 정답을 누락으로 센다", async () => {
  const broken = { ...mockProvider, extract: async () => ({}) };
  const r = await evaluate(cases, broken);
  expect(r.failed).toEqual(["R-1"]);
  expect(r.critical).toHaveLength(2);
});

test("SAC-12 조건을 아무것도 내지 않아도 원문의 조건 문장은 확인 필요로 남아 누락이 아니다", async () => {
  const r = await evaluate(cases, provider([]));
  expect(r.omitted).toEqual({ hit: 0, total: 2 });
  expect(r.recall).toEqual({ hit: 0, total: 1 });
});
