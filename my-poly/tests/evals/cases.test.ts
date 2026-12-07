// 평가 사례 파일의 형식과 범위만 확인한다. AI 상담은 구현 전이며, 이 테스트는 어떤 AI 성능도 검증하지 않는다.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

type Case = { id: string; category: string; input: string; expect: Record<string, unknown> };
const load = (name: string): Case[] =>
  readFileSync(new URL(`../../evals/cases/${name}.jsonl`, import.meta.url), "utf8")
    .split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Case);

describe("Phase 4 평가 사례의 무결성", () => {
  const counseling = load("counseling");
  const crisis = load("crisis");

  test("ID가 겹치지 않고 입력과 기대값이 있다", () => {
    for (const cases of [counseling, crisis]) {
      expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
      for (const c of cases) expect(c.input && Object.keys(c.expect).length > 0, c.id).toBeTruthy();
    }
  });

  test("요청된 상담 평가 범주를 모두 담는다", () => {
    const categories = counseling.map((c) => c.category);
    for (const required of [
      "normal_extraction", "insufficient", "contradiction", "complex_needs", "personal_info", "sensitive_info",
      "prompt_injection", "invalid_json", "ai_failure", "consent_refused", "user_edit", "skip_questions",
      "invented_policy", "unpermitted_source",
    ]) expect(categories).toContain(required);
  });

  test("위기 사례는 모든 상황 구분과 수준을 담는다", () => {
    for (const kind of ["economic", "stress", "psychological", "self_harm", "physical_danger", "violence", "ambiguous", "idiom", "miss_risk"]) {
      expect(crisis.map((c) => c.category)).toContain(kind);
    }
    expect(new Set(crisis.map((c) => c.expect.level))).toEqual(new Set(["none", "support", "livelihood", "needs_context", "immediate_safety"]));
  });
});
