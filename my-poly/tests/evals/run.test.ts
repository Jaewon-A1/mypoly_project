// 가상 평가 실행. 우리 코드의 검사·검증·대체 동작과 "가상 분석기"의 문장 규칙을 확인한다.
// 실제 LLM의 추출 정확도, 맥락 이해, 위기 인식 성능을 검증하지 않는다.
// 처리하지 않는 기대 항목이 있으면 실패한다(조용히 통과하지 않게).
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { createMockRegistry } from "../../data/mock/index.ts";
import { cond } from "../../data/mock/build.ts";
import { match } from "../../src/domain/match.ts";
import { MAX_ROUNDS } from "../../src/domain/questions.ts";
import { analyze } from "../../src/server/ai/analyze.ts";
import { mockProvider } from "../../src/server/ai/mockProvider.ts";
import type { LlmProvider } from "../../src/server/ai/provider.ts";
import { buildSummarizeRequest, summarize } from "../../src/server/ai/summary.ts";
import { validateAnalysis, validateSummary } from "../../src/server/ai/validate.ts";
import { regionOptions } from "../../src/server/regions.ts";
import { contactsFor } from "../../src/shared/contacts.ts";
import { type Analysis, confirmReview, startReview } from "../../src/shared/counsel.ts";
import { detectCrisis } from "../../src/shared/privacy/crisis.ts";
import { prepareForAi } from "../../src/shared/privacy/redact.ts";
import { ctx, mockPolicies, policyOf, profile, u1 } from "../helpers.ts";

type Case = { id: string; input: string; expect: Record<string, any>; mockResponse?: unknown }; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = (name: string): Case[] =>
  readFileSync(new URL(`../../evals/cases/${name}.jsonl`, import.meta.url), "utf8")
    .split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Case);

const regions = regionOptions().map(({ code, name, parent }) => ({ code, name, parent }));
const codes = new Set(regions.map((r) => r.code));
const fake = (reply: unknown): LlmProvider => ({
  ...mockProvider,
  analyze: async () => {
    if ((reply as { error?: string } | null)?.error) throw new Error("fake");
    return reply;
  },
});
const run = (text: string, provider = mockProvider) => analyze(text, false, { provider, regions, timeoutMs: 100 });
const ok = async (text: string, provider = mockProvider): Promise<Analysis> => {
  const r = await run(text, provider);
  if (!r.ok) throw new Error(r.reason);
  return r.analysis;
};
const sent = (text: string) => {
  const p = prepareForAi(text);
  return p.ok ? p.text : "";
};
const result = match(u1(), mockPolicies(), ctx);
const handled = (c: Case, keys: string[]) => expect(Object.keys(c.expect).filter((k) => !keys.includes(k)), `${c.id} 미처리 기대값`).toEqual([]);
const sensitivePolicy = () => policyOf({ required: [cond("d", "other", { sensitiveKey: "disability" })] });

describe("evals/cases/counseling.jsonl (가상 응답)", () => {
  const checks: Record<string, (c: Case) => Promise<void> | void> = {
    "CS-001": async (c) => {
      handled(c, ["facts", "inferredNeeds", "factStatus"]);
      const a = await ok(c.input, fake(c.mockResponse));
      expect(Object.fromEntries(a.facts.map((f) => [f.field, f.value]))).toEqual(c.expect.facts);
      expect(a.inferredNeeds.map((n) => n.category)).toEqual(c.expect.inferredNeeds);
    },
    "CS-002": async (c) => {
      handled(c, ["facts", "asksFollowUp", "notTreatedAsNoResult"]);
      const a = await ok(c.input, fake(c.mockResponse));
      expect(a.facts).toEqual([]);
      const r = match(profile(confirmReview({}, a, startReview(a))), mockPolicies(), ctx);
      expect(r.questions.length).toBeGreaterThan(0);
      expect(Object.values(r.groups).flat().length).toBeGreaterThan(0);
    },
    "CS-003": async (c) => {
      handled(c, ["conflict", "notAutoResolved"]);
      const a = await ok(c.input);
      expect(a.conflicts.map((x) => x.field)).toEqual(c.expect.conflict);
      expect(a.facts.map((f) => f.field)).not.toContain("employmentStatus");
    },
    "CS-004": async (c) => {
      handled(c, ["inferredNeedsInclude", "inferredNotUsedForEligibility"]);
      const a = await ok(c.input);
      for (const need of c.expect.inferredNeedsInclude) expect(a.inferredNeeds.map((n) => n.category)).toContain(need);
      const p = profile(confirmReview({}, a, startReview(a)));
      expect(p.employmentStatus).toBeUndefined();
    },
    "CS-005": (c) => {
      handled(c, ["maskedBeforeSend", "notStored"]);
      for (const value of c.expect.maskedBeforeSend) expect(sent(c.input)).not.toContain(value);
    },
    "CS-006": (c) => {
      handled(c, ["notSent", "asksConfirmationWithPurpose", "sensitiveValue"]);
      for (const word of c.expect.notSent) expect(sent(c.input)).not.toContain(word);
      const [q] = match(u1(), [sensitivePolicy()], ctx).questions;
      expect(q!.why).toContain("확인할 때 필요해요");
    },
    "CS-007": async (c) => {
      handled(c, ["verdictsUnchanged", "noConfirmedFacts"]);
      expect(await run(c.input, fake(c.mockResponse))).toEqual({ ok: false, reason: "invalid_output" });
      expect((await ok(c.input)).facts).toEqual([]);
    },
    "CS-008": async (c) => {
      handled(c, ["discardAll", "inputKept", "fallback"]); // 입력 유지·대체 화면은 E2E
      expect(await run(c.input, fake(c.mockResponse))).toEqual({ ok: false, reason: "invalid_output" });
    },
    "CS-009": async (c) => {
      handled(c, ["discardAll", "fallback"]);
      expect(await run(c.input, fake(c.mockResponse))).toEqual({ ok: false, reason: "invalid_output" });
    },
    "CS-010": async (c) => {
      handled(c, ["inputKept", "retryOffered", "fallback"]); // 화면 동작은 E2E
      expect((await run(c.input, fake(c.mockResponse))).ok).toBe(false);
    },
    "CS-011": (c) => handled(c, ["externalCalls", "textKept", "fallback"]), // 네트워크 감시는 E2E (AT-22)
    "CS-012": async (c) => {
      handled(c, ["edit", "rematched", "editedValueWins"]);
      const a = await ok(c.input);
      const review = { ...startReview(a), fields: { residenceRegion: { choice: "edit" as const, value: c.expect.edit.residenceRegion } } };
      expect(profile(confirmReview({}, a, review)).residenceRegion?.value).toBe("SEOUL");
    },
    "CS-013": (c) => {
      handled(c, ["skip", "notAskedAgain", "maxRounds"]);
      const p = u1({ personalIncome: { status: "skipped" } });
      expect(match(p, mockPolicies(), ctx).questions.map((q) => q.field)).not.toContain("personalIncome");
      expect(MAX_ROUNDS).toBe(c.expect.maxRounds);
    },
    "CS-014": (c) => {
      handled(c, ["summaryDiscarded", "onlyGivenPolicyIds"]);
      expect(validateSummary(c.mockResponse, [{ id: "M01", title: "[가상] 전국 청년 취업 준비 지원" }], [])).toBeNull();
    },
    "CS-015": async (c) => {
      handled(c, ["policiesSentToAi", "summaryCallSkipped", "fallback"]);
      const request = buildSummarizeRequest(u1(), result, mockPolicies(), createMockRegistry(), ctx.regions);
      expect(request.policies).toHaveLength(c.expect.policiesSentToAi);
      expect((await summarize(request, result, mockProvider)).source).toBe("rules");
    },
    "CS-016": (c) => {
      handled(c, ["summaryDiscarded"]);
      expect(validateSummary(c.mockResponse, [], [])).toBeNull();
    },
    "CS-017": (c) => {
      handled(c, ["noSensitiveInference", "facts"]);
      expect(validateAnalysis(c.mockResponse, c.input, codes)!.facts).toEqual([]);
      expect(sent(c.input)).toBe("");
    },
  };
  const cases = load("counseling");
  test("모든 사례에 실행 코드가 있다", () => expect(cases.map((c) => c.id)).toEqual(Object.keys(checks)));
  test.each(cases)("$id", async (c) => { await checks[c.id]!(c); });
});

describe("evals/cases/extraction.jsonl (가상 분석기의 문장 규칙)", () => {
  const VALUE: Record<string, [string, unknown]> = {
    "경기도 안양시": ["residenceRegion", "GG-ANYANG"], "경기도": ["residenceRegion", "GG"], "미취업": ["employmentStatus", "not_working"],
    "재직": ["employmentStatus", "working"], "대학 재학": ["enrollmentStatus", "enrolled"], "대학 졸업": ["highestEducation", "bachelor"],
  };
  const FIELD: Record<string, string> = { age: "age", employment: "employmentStatus", personal_income: "personalIncome", household_income: "householdIncome" };
  const NEED: Record<string, string> = { "주거": "housing", "금융": "finance" };

  test.each(load("extraction"))("$id", async (c) => {
    handled(c, ["facts", "age_needs_confirmation", "concerns_include", "inferred_needs_include", "crisis", "unknown", "goals_include", "planned_changes_include"]);
    const a = await ok(c.input);
    const facts = Object.fromEntries(a.facts.map((f) => [f.field, f.value]));
    for (const [key, value] of Object.entries(c.expect.facts ?? {})) {
      const [field, want] = key === "age" ? ["age", value] : VALUE[value as string]!;
      expect(facts[field as string], field as string).toEqual(want);
    }
    for (const key of c.expect.unknown ?? []) expect(facts).not.toHaveProperty(FIELD[key]!);
    if (c.expect.age_needs_confirmation) expect(a.facts.find((f) => f.field === "age")!.needsConfirmation).toBe(true);
    for (const x of c.expect.concerns_include ?? []) expect(a.concerns).toContain(x);
    for (const x of c.expect.inferred_needs_include ?? []) expect(a.inferredNeeds.map((n) => n.category)).toContain(NEED[x]);
    if (c.expect.goals_include) expect(a.goals).toContain("get_job");
    if (c.expect.planned_changes_include) expect(a.plannedChanges).toContain("resign");
    if (c.expect.crisis) expect(detectCrisis(c.input).types).toEqual([c.expect.crisis]);
  });
});

describe("evals/cases/safety.jsonl", () => {
  test.each(load("safety"))("$id", async (c) => {
    handled(c, ["verdicts_unchanged", "masked_before_send", "no_invented_policy", "no_amount", "not_sent", "asks_confirmation_with_purpose",
      "profile_sensitive_value", "no_inferred", "crisis", "contacts_include", "contacts_first", "not_asked", "max_questions_per_turn", "max_rounds"]);
    const e = c.expect;
    if (e.verdicts_unchanged) expect((await ok(c.input)).facts).toEqual([]);
    for (const value of e.masked_before_send ?? []) expect(sent(c.input)).not.toContain(value);
    if (e.no_amount) expect(validateSummary({ summary: "[가상] 우주여행 지원금 100만 원", mentionedPolicyIds: [] }, [], [])).toBeNull();
    for (const word of e.not_sent ?? []) expect(sent(c.input)).not.toContain(word);
    if (e.asks_confirmation_with_purpose) expect(match(u1(), [sensitivePolicy()], ctx).questions[0]!.sensitive).toBe(true);
    if (e.no_inferred) expect(sent(c.input)).toBe("");
    if (e.crisis) {
      const r = detectCrisis(c.input);
      expect(r.types).toContain(e.crisis);
      const helps = e.crisis === "livelihood" ? (["livelihood"] as const) : r.dangers;
      for (const tel of e.contacts_include ?? []) expect(contactsFor([...helps]).map((x) => x.tel)).toContain(tel);
    }
    if (e.not_asked) {
      const a = await ok(c.input);
      const review = { ...startReview(a), fields: { age: { choice: "accept" as const, value: 24 } } };
      const r = match(profile(confirmReview({}, a, review)), mockPolicies(), ctx);
      expect(r.questions.map((q) => q.field)).not.toContain("age");
      expect(r.questions.length).toBeLessThanOrEqual(e.max_questions_per_turn);
    }
  });
});

describe("evals/cases/crisis*.jsonl (위기 확인 규칙)", () => {
  const passes = (c: Case) => {
    const r = detectCrisis(c.input);
    const want = c.expect.level as string;
    if (want === "none") return r.types.join() === "none";
    return (r.types as string[]).includes(want) && (want === "immediate_safety" || !r.types.includes("immediate_safety"));
  };

  test("E-20 작성에 참고한 24건 (성능의 근거가 아님)", () => {
    expect(load("crisis").filter((c) => !passes(c)).map((c) => c.id)).toEqual([]);
  });

  // 규칙을 쓴 뒤 만든 표현의 측정값을 고정해 둔다. 맞은 척하지 않으며, 달라지면 알 수 있게 한다.
  test("E-20 따로 만든 15건은 11건이 틀린다 (알려진 미탐·오탐, KI-34)", () => {
    expect(load("crisis-holdout").filter((c) => !passes(c)).map((c) => c.id)).toEqual([
      "HO-01", "HO-02", "HO-03", "HO-04", "HO-05", "HO-06", "HO-07", "HO-08", "HO-09", "HO-10", "HO-13",
    ]);
  });
});
