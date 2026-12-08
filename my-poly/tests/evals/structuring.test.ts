// 구조화 개발 세트의 형식과 범위만 확인한다. 어떤 AI 성능도 검증하지 않는다.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

type Case = { id: string; tags: string[]; fields: Record<string, string>; after?: Record<string, string>; expect: { conditions: { ref: string; quote: string }[]; invalidated?: string[] } };
const cases = readFileSync(new URL("../../evals/structuring/development.jsonl", import.meta.url), "utf8")
  .split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Case);
const TAGS = ["age_region", "income_household", "and_or", "exception", "duplicate_benefit", "period", "ambiguous", "conflict", "injection", "change"];

test("열 가지 유형을 모두 담고, 정답의 인용문은 원문에 그대로 있다", () => {
  expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
  for (const tag of TAGS) expect(cases.some((c) => c.tags.includes(tag)), tag).toBe(true);
  for (const c of cases) {
    const text = Object.values(c.fields).join("\n");
    expect(text, c.id).toContain("[가상]");
    for (const condition of c.expect.conditions) expect(text, `${c.id} ${condition.ref}`).toContain(condition.quote);
  }
});

test("원문 변경 사례는 바뀐 원문에서 사라지는 근거를 지정한다", () => {
  for (const c of cases.filter((x) => x.tags.includes("change"))) {
    const after = Object.values(c.after!).join("\n");
    for (const condition of c.expect.conditions) expect(after.includes(condition.quote), condition.ref).toBe(!c.expect.invalidated!.includes(condition.ref));
  }
});
