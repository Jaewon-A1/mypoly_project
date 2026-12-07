// 화면 입력 → 표준 프로필, 추가 질문 규칙, 디자인 토큰.
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { cond, textOnly } from "../../data/mock/build.ts";
import { match } from "../../src/domain/match.ts";
import { profileSchema } from "../../src/domain/model/profile.ts";
import { INCOME_BANDS } from "../../src/domain/options.ts";
import { MAX_ROUNDS, QUESTIONS_PER_ROUND } from "../../src/domain/questions.ts";
import {
  answer, displayValue, FIELDS, type FieldName, type FieldSpec, getField, mark, parseNumber, type ProfileDraft,
} from "../../src/shared/find.ts";
import { ctx, f, mockPolicies, policyOf, U1, u1 } from "../helpers.ts";

const names = Object.keys(FIELDS) as FieldName[];
const sample = (spec: FieldSpec): unknown[] =>
  spec.type === "choice" ? spec.choices.map((c) => c.value)
  : spec.type === "multi" ? [spec.choices.map((c) => c.value)]
  : spec.type === "number" ? [spec.min * spec.multiplier, spec.max * spec.multiplier]
  : spec.type === "income" ? INCOME_BANDS.map((b) => b.range)
  : ["GG-ANYANG"];

describe("입력 → 프로필", () => {
  test("모든 항목의 모든 선택지가 표준 프로필 검증을 통과한다", () => {
    for (const name of names) {
      for (const value of sample(FIELDS[name])) {
        const draft = answer({}, name, value);
        const parsed = profileSchema.safeParse(draft);
        expect(parsed.success, `${name}=${JSON.stringify(value)}`).toBe(true);
        expect(getField(draft, name)!.value).toEqual(value);
      }
      for (const status of ["unknown", "skipped"] as const) {
        expect(profileSchema.safeParse(mark({}, name, status)).success, `${name} ${status}`).toBe(true);
      }
    }
  });

  test("AC-02-4 한 항목을 고쳐도 다른 값은 남고, 딸린 값만 지워진다", () => {
    let d: ProfileDraft = answer(answer(answer({}, "age", 25), "employmentStatus", "working"), "workTypes", ["part_time"]);
    d = answer(d, "age", 26);
    expect([getField(d, "age")!.value, getField(d, "workTypes")!.value]).toEqual([26, ["part_time"]]);
    d = answer(d, "employmentStatus", "not_working");
    expect(getField(d, "workTypes")).toBeUndefined();
    expect(getField(d, "age")!.value).toBe(26);
  });

  test("건너뜀·잘 모르겠어요·소득 없음이 서로 다르게 보인다", () => {
    const none = INCOME_BANDS[0]!.range;
    const show = (d: ProfileDraft) => displayValue("personalIncome", getField(d, "personalIncome"), []);
    expect([show({}), show(mark({}, "personalIncome", "unknown")), show(mark({}, "personalIncome", "skipped")), show(answer({}, "personalIncome", none))])
      .toEqual(["건너뜀", "잘 모르겠어요", "응답하지 않음", "소득 없음"]);
  });

  test("EX-02-2 나이 입력 검증", () => {
    const spec = FIELDS.age as Extract<FieldSpec, { type: "number" }>;
    for (const bad of ["", "abc", "-1", "20.5", "121"]) expect(parseNumber(spec, bad), bad).toHaveProperty("error");
    expect(parseNumber(spec, " 25 ")).toEqual({ value: 25 });
  });
});

describe("추가 질문", () => {
  const income = (extra = {}) => cond("i", "income", { basis: "household", method: "amount", max: 2_000_000, period: "monthly", ...extra });
  const policy = (required: Parameters<typeof policyOf>[0]) => policyOf({ situationTags: ["not_working"], ...required });

  test("AC-08-4 답한 항목은 구간이 기준에 걸쳐도 다시 묻지 않는다", () => {
    const p = policy({ required: [income()] });
    expect(match(u1(), [p], ctx).questions.map((q) => q.field)).toEqual(["householdIncome"]);
    for (const answered of [f({ min: 1_000_000, max: 3_000_000, period: "monthly" as const }), { status: "unknown" as const }, { status: "skipped" as const }]) {
      const r = match(u1({ householdIncome: answered }), [p], ctx);
      expect(r.groups.B).toHaveLength(1);
      expect(r.questions).toEqual([]);
    }
  });

  test("답해도 바뀌지 않는 조건(서술형·가구 자산·미충족 정책)은 묻지 않는다", () => {
    const policies = [
      policy({ completeness: "partial", required: [textOnly("t", "[가상] 서술")] }),
      policyOf({ required: [cond("a", "asset", { basis: "household", max: 1 })] }, "Q"),
      policyOf({ required: [income(), cond("j", "employment", { employmentStatus: ["working"] })] }, "R"),
    ];
    expect(match(u1(), policies, ctx).questions).toEqual([]);
  });

  test("한 번에 1~2개, 관련성 높은 정책을 먼저, 민감정보는 마지막에 하나만", () => {
    const r = match(u1(), mockPolicies(), ctx);
    expect(r.questions.length).toBe(QUESTIONS_PER_ROUND);
    expect(MAX_ROUNDS).toBe(3);
    expect(r.questions.every((q) => !q.sensitive && q.field in FIELDS)).toBe(true);
    const only = policyOf({ required: [cond("d", "other", { sensitiveKey: "disability" })] });
    const [q] = match(u1(), [only], ctx).questions;
    expect([q!.field, q!.sensitive]).toEqual(["sensitive.disability", true]);
    expect(q!.why).toContain("답하지 않아도 돼요");
  });

  test("AC-15-2 AC-08-3 질문에는 목적이 있고 식별 정보를 묻지 않는다", () => {
    for (const q of match(u1(), mockPolicies(), ctx).questions) expect(q.why).toContain("확인할 때 필요해요");
    expect(names.join()).not.toMatch(/name|phone|resident|email|account/i);
  });

  test("건너뛰기를 반복하면 새 항목만 나오고 결국 끝난다", () => {
    let draft: ProfileDraft = { ...U1 };
    const seen: string[] = [];
    for (let round = 0; round < 20; round++) {
      const r = match(profileSchema.parse(draft), mockPolicies(), ctx);
      if (r.questions.length === 0) break;
      for (const q of r.questions) {
        expect(seen).not.toContain(q.field);
        seen.push(q.field);
        draft = mark(draft, q.field as FieldName, "skipped");
      }
    }
    expect(match(profileSchema.parse(draft), mockPolicies(), ctx).questions).toEqual([]);
  });
});

describe("D-50 소득 산정 기준", () => {
  test("세후·소득인정액 기준 조건은 세전 입력으로 판정하지 않는다", () => {
    const p = u1({ personalIncome: f(INCOME_BANDS[0]!.range) });
    for (const taxBasis of ["after_tax", "recognized"]) {
      const spec = policyOf({ required: [cond("i", "income", { basis: "personal", method: "amount", max: 1_000_000, period: "monthly", taxBasis })] });
      const [e] = match(p, [spec], ctx).groups.C.concat(match(p, [spec], ctx).groups.B);
      expect([e!.verdict, e!.conditions[0]!.reason]).toEqual(["needs_check", "basis_mismatch"]);
    }
  });
});

describe("V-21 디자인 토큰", () => {
  test("화면 코드에 색상 값을 직접 쓰지 않는다", () => {
    const root = resolve(import.meta.dirname, "../../src");
    const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((p) => p.endsWith(".tsx"));
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) expect(readFileSync(join(root, file), "utf8"), file).not.toMatch(/#[0-9a-fA-F]{6}\b|rgba?\(/);
  });
});
