// 경계값, 값의 상태 구분, 전체 Mock에 대한 불변 조건.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { age, cond, lives, nationwide } from "../../data/mock/build.ts";
import type { PolicySpec } from "../../data/mock/build.ts";
import { evaluatePolicy, match } from "../../src/domain/match.ts";
import { conditionSchema, leaves, policySchema } from "../../src/domain/model/policy.ts";
import { moneyRangeSchema, profileSchema } from "../../src/domain/model/profile.ts";
import { INCOME_BANDS } from "../../src/domain/options.ts";
import { computeRecruit, seoulNow } from "../../src/domain/recruit.ts";
import { applyInfoSchema } from "../../src/domain/model/policy.ts";
import { hasValidEvidence, policyLevel, usableForVerdict } from "../../src/domain/verification.ts";
import { ctx, f, mockPolicies, mockPolicy, policyOf, profile, run, u1, type ProfileInput } from "../helpers.ts";

const band = (id: string) => f(INCOME_BANDS.find((b) => b.id === id)!.range);
const WON = 10_000;

describe("값의 상태 구분 (TK-101)", () => {
  test("미확인·응답 안 함·해당 없음에는 값이 없고, 소득 없음은 0원이라는 값", () => {
    for (const status of ["unknown", "skipped", "not_applicable"] as const) {
      expect(profileSchema.safeParse({ age: { status } }).success, status).toBe(true);
      expect(profileSchema.safeParse({ age: { status, value: 20 } }).success, status).toBe(false);
    }
    expect(profileSchema.safeParse({ age: { status: "confirmed" } }).success).toBe(false);
    expect(band("none").value).toEqual({ min: 0, max: 0, period: "monthly" });
  });

  test("AC-02-3 이름·전화번호 같은 필드는 받지 않는다", () => {
    expect(profileSchema.safeParse({ name: "가상" }).success).toBe(false);
    expect(profileSchema.safeParse({ phone: "x" }).success).toBe(false);
  });

  test("겹치는 상태를 함께 가질 수 있다 (재학 + 아르바이트 + 구직)", () => {
    const p = u1({
      employmentStatus: f("working"), workTypes: f(["part_time"]), jobSeeking: f(true),
      enrollmentStatus: f("enrolled"), enrollmentLevel: f("university"),
    });
    const spec: PolicySpec = {
      required: [
        cond("j", "employment", { jobSeeking: true, workTypes: ["part_time"] }),
        cond("s", "education", { enrollmentStatus: ["enrolled"] }),
      ],
    };
    expect(run(p, spec).verdict).toBe("eligible");
  });

  test("잘못된 값은 거부", () => {
    expect(profileSchema.safeParse({ age: f(-1) }).success).toBe(false);
    expect(profileSchema.safeParse({ age: f(20.5) }).success).toBe(false);
    expect(moneyRangeSchema.safeParse({ min: 5, max: 3, period: "monthly" }).success).toBe(false);
    expect(profileSchema.safeParse({ goals: ["자유 서술"] }).success).toBe(false);
    for (const bad of [age("a", 40, 20), age("a"), cond("r", "region", { basis: "residence", scope: "restricted" })]) {
      expect(conditionSchema.safeParse(bad).success, JSON.stringify(bad.value)).toBe(false);
    }
    expect(policySchema.safeParse({ ...mockPolicy("M01"), sourceUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(policySchema.safeParse({ ...mockPolicy("M01"), title: "" }).success).toBe(false);
    expect(applyInfoSchema.safeParse({ periodType: "fixed", start: "2026-02-30" }).success).toBe(false);
  });

  test("AC-16-1 AC-16-2 구조화 조건에는 원문에 있는 근거가 필요", () => {
    expect(conditionSchema.safeParse({ ...age("a", 19, 34), evidence: [] }).success).toBe(false);
    const c = conditionSchema.parse(age("a", 19, 34, { originalText: "만 19~34세" }));
    expect(hasValidEvidence(c, { a: "대상: 만 19~34세 청년" })).toBe(true);
    expect(hasValidEvidence(c, { a: "대상: 만 19~39세 청년" })).toBe(false);
  });
});

describe("검증 수준", () => {
  test("AC-16-3 L0~L3는 판정에 쓰지 않고 L1 확인 코드와 L4만 쓴다", () => {
    const make = (verificationLevel: number, extra = {}) => conditionSchema.parse(age("a", 19, 34, { verificationLevel, ...extra }));
    expect([0, 1, 2, 3, 4].map((l) => usableForVerdict(make(l)))).toEqual([false, false, false, false, true]);
    expect(usableForVerdict(make(1, { meaningConfirmed: true }))).toBe(true);
    for (const anomaly of ["conflict", "stale", "unavailable"]) expect(usableForVerdict(make(4, { anomaly }))).toBe(false);
    expect(usableForVerdict(make(4, { assumed: true }))).toBe(false);
  });

  test("Mock의 L0~L4와 complete 부여 규칙", () => {
    expect(["M29", "M30", "M31", "M32", "M33"].map((id) => policyLevel(mockPolicy(id)))).toEqual([0, 1, 2, 3, 4]);
    expect(policySchema.safeParse({ ...mockPolicy("M32"), eligibility: { ...mockPolicy("M32").eligibility, completeness: "complete" } }).success).toBe(false);
  });

  test("AC-16-5 AI 없이 L1 데이터만으로 조회·매칭이 동작", () => {
    expect(evaluatePolicy(u1(), mockPolicy("M30"), ctx).group).toBe("B");
  });
});

describe("연령·소득 경계", () => {
  test("출생연도 기준은 경계 ±1세를 확정하지 않는다", () => {
    const state = (a: number) => run(u1({ age: f(a) }), { required: [age("a", 19, 34, {}, { basis: "birth_year" })] }).conditions[0]!.state;
    expect([17, 18, 20, 21, 33, 35, 36].map(state)).toEqual(["unmet", "needs_check", "needs_check", "met", "needs_check", "needs_check", "unmet"]);
  });

  test("소득 선택지 구간은 빈틈과 겹침이 없다", () => {
    const ranges = INCOME_BANDS.map((b) => b.range);
    expect(ranges[1]!.min).toBe(1);
    for (let i = 2; i < ranges.length; i++) expect(ranges[i]!.min).toBe(ranges[i - 1]!.max);
    expect(ranges.at(-1)!.max).toBeNull();
  });

  const amount = (value: object) => ({ required: [cond("i", "income", { basis: "personal", method: "amount", period: "monthly", ...value })] });
  const income = (id: string, value: object) => run(u1({ personalIncome: band(id) }), amount(value)).conditions[0]!.state;

  test("구간이 기준에 걸치면 확정하지 않는다", () => {
    expect(income("100_200", { max: 200 * WON })).toBe("met");
    expect(income("200_300", { max: 200 * WON })).toBe("needs_check"); // 정확히 200만 원은 대상
    expect(income("200_300", { max: 200 * WON, maxInclusive: false })).toBe("unmet");
    expect(income("100_200", { max: 150 * WON })).toBe("needs_check");
    expect(income("100_200", { max: 100 * WON, maxInclusive: false })).toBe("unmet");
    expect(income("none", { max: 100 * WON })).toBe("met");
    expect(income("none", { min: 1 })).toBe("unmet");
    expect(income("over_500", { max: 400 * WON })).toBe("unmet");
    expect(income("over_500", { max: 600 * WON })).toBe("needs_check");
    expect(income("under_100", { min: 100 * WON })).toBe("unmet");
  });

  test("월 소득으로 연소득을 추정하지 않는다", () => {
    const e = evaluatePolicy(u1({ personalIncome: band("none") }), mockPolicy("M10"), ctx);
    expect(e.conditions[0]!.reason).toBe("period_mismatch");
  });

  test("개인 소득을 가구 소득 조건에 쓰지 않는다", () => {
    const e = evaluatePolicy(u1({ personalIncome: band("over_500") }), mockPolicy("M12"), ctx);
    expect([e.conditions[0]!.state, e.conditions[0]!.missingFields]).toEqual(["needs_check", ["householdIncome"]]);
  });

  test("기준 중위소득: 연도·가구원 수가 모두 있어야 계산", () => {
    const at = (size: number | undefined, min: number, max: number, year = 2026) =>
      run(
        u1({ householdIncome: f({ min, max, period: "monthly" as const }), ...(size && { householdSize: f(size) }) }),
        { required: [cond("m", "income", { basis: "household", method: "median_ratio", max: 150, year })] },
      ).conditions[0]!;
    // 가상 표: 1인 200만 원 → 150% = 300만 원
    expect(at(1, 200 * WON, 300 * WON).state).toBe("met");
    expect(at(1, 300 * WON, 400 * WON).state).toBe("needs_check");
    expect(at(1, 400 * WON, 500 * WON).state).toBe("unmet");
    expect(at(2, 300 * WON, 400 * WON).state).toBe("met");
    expect(at(undefined, 0, 0).reason).toBe("missing_input");
    expect(at(1, 0, 0, 2025).reason).toBe("no_reference_data");
    expect(at(9, 0, 0).reason).toBe("no_reference_data");
  });

  test("가상 중위소득 표는 가상이 아닌 정책에 적용하지 않는다", () => {
    const real = { ...mockPolicy("M02"), isMock: false };
    const p = u1({ householdSize: f(1), householdIncome: band("none") });
    expect(evaluatePolicy(p, real, ctx).conditions.find((c) => c.kind === "income")!.reason).toBe("no_reference_data");
  });

  test("건강보험료·자산 경계와 거주 기간", () => {
    const premium = (v: number) => evaluatePolicy(u1({ healthInsuranceMonthly: f(v) }), mockPolicy("M13"), ctx).conditions[0]!.state;
    expect([premium(10 * WON), premium(10 * WON + 1)]).toEqual(["met", "unmet"]);
    const asset = (v: number) => evaluatePolicy(u1({ assets: f(v) }), mockPolicy("M14"), ctx).conditions[1]!.state;
    expect([asset(5000 * WON), asset(5000 * WON + 1)]).toEqual(["met", "unmet"]);
    const months = (m?: number) => evaluatePolicy(u1(m === undefined ? {} : { residenceMonths: f(m) }), mockPolicy("M47"), ctx).conditions[0]!.state;
    expect([months(), months(5), months(6)]).toEqual(["needs_check", "unmet", "met"]);
  });
});

describe("모집 상태 (policy-processing 6절)", () => {
  const status = (input: object, now = { date: "2026-12-07", time: "12:00" }) =>
    computeRecruit(applyInfoSchema.parse(input), now).status;
  const fixed = (start: string, end: string, more = {}) => ({ periodType: "fixed", start, end, ...more });

  test("T-17 T-18 표의 모든 상황", () => {
    expect(status(fixed("2026-12-07", "2026-12-07"))).toBe("open");
    expect(status(fixed("2026-12-08", "2026-12-31"))).toBe("upcoming");
    expect(status(fixed("2026-01-01", "2026-12-06"))).toBe("closed");
    expect(status({ periodType: "always", budgetLimited: true })).toBe("always");
    expect(status(fixed("2026-01-01", "2026-12-06", { extensionMentioned: true }))).toBe("unknown");
    expect(status(fixed("2026-01-01", "2026-12-06", { extensionMentioned: true, extendedEnd: "2026-12-20" }))).toBe("open");
    expect(status({ periodType: "closed" })).toBe("closed");
    expect(status({ periodType: "closed", end: "2026-12-31" })).toBe("unknown");
    expect(status({ periodType: "unknown", budgetLimited: true })).toBe("unknown");
    expect(status({ periodType: "unknown", multipleRounds: true })).toBe("unknown");
    expect(status(fixed("2026-12-31", "2026-01-01"))).toBe("unknown");
  });

  test("마감 시각까지 비교하고 기준일은 서울 시간", () => {
    const apply = fixed("2026-12-01", "2026-12-07", { endTime: "18:00" });
    expect(status(apply, { date: "2026-12-07", time: "18:00" })).toBe("open");
    expect(status(apply, { date: "2026-12-07", time: "18:01" })).toBe("closed");
    expect(seoulNow(new Date("2026-12-06T15:30:00Z"))).toEqual({ date: "2026-12-07", time: "00:30" });
  });
});

const PERSONAS: ProfileInput[] = [
  {},
  { age: f(25), residenceRegion: f("GG-ANYANG"), employmentStatus: f("not_working"), interests: ["jobs"] },
  {
    age: f(25), residenceRegion: f("GG-ANYANG"), employmentStatus: f("not_working"), jobSeeking: f(true),
    enrollmentStatus: f("not_enrolled"), highestEducation: f("bachelor"), personalIncome: band("none"),
    householdIncome: band("none"), householdSize: f(1), residenceMonths: f(24), assets: f(0), housingType: f("monthly_rent"),
    ownsNoHome: f(true), interests: ["jobs", "housing"], goals: ["get_job", "move_out"],
  },
  { age: f(31), residenceRegion: f("SEOUL-MAPO"), employmentStatus: f("working"), workTypes: f(["freelancer"]), interests: ["finance"] },
  { age: f(60), residenceRegion: f("DAEGU"), employmentStatus: f("working") },
];

describe("전체 Mock 불변 조건", () => {
  const policies = mockPolicies();
  const results = PERSONAS.map((input) => ({ input, r: match(profile(input), policies, ctx) }));
  const flat = (r: ReturnType<typeof match>) => [...Object.values(r.groups).flat(), ...r.otherRegion, ...Object.values(r.excluded).flat()];

  test("AC-05-7 한 정책은 한 분류에만 속한다", () => {
    for (const { r } of results) {
      expect(flat(r).map((e) => e.policyId).sort()).toEqual(policies.map((p) => p.id).sort());
    }
  });

  test("AC-16-6 A는 검수 완료 + 모든 조건 L4 + 조건 충족일 때만", () => {
    let seen = 0;
    for (const { r } of results) {
      for (const e of r.groups.A) {
        const p = policies.find((x) => x.id === e.policyId)!;
        expect(e.verdict).toBe("eligible");
        expect(p.review.status).toBe("done");
        expect(leaves([...p.eligibility.required, ...p.eligibility.exclusions]).every((c) => c.verificationLevel === 4)).toBe(true);
        seen++;
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  test("AC-03-3 AC-04-6 관심 분야·목표를 바꿔도 자격 판정은 같다", () => {
    for (const { input, r } of results) {
      const other = match(profile({ ...input, interests: ["culture"], goals: ["health_care"], inferredNeeds: ["welfare"] }), policies, ctx);
      const verdicts = (m: ReturnType<typeof match>) => Object.fromEntries(flat(m).map((e) => [e.policyId, [e.verdict, e.conditions]]));
      expect(verdicts(other)).toEqual(verdicts(r));
    }
  });

  test("AC-09-2 정책 수를 줄여도(결과가 적어도) 같은 정책의 평가는 같다", () => {
    for (const { input, r } of results) {
      const some = policies.slice(0, 3);
      const small = match(profile(input), some, ctx);
      for (const e of flat(small)) expect(e).toEqual(flat(r).find((x) => x.policyId === e.policyId));
    }
  });

  test("AC-04-4 같은 입력은 같은 결과이며 정책 순서와 무관", () => {
    for (const { input, r } of results) expect(match(profile(input), [...policies].reverse(), ctx)).toEqual(r);
  });

  test("AC-05-4 같은 분류에서 모집 중·상시가 먼저, 그다음 맞춤도 순", () => {
    for (const { r } of results) {
      for (const list of [r.groups.A, r.groups.C]) {
        const keys = list.map((e) => (e.recruit.status === "open" || e.recruit.status === "always" ? 1000 : 0) + (e.fit.score ?? -1));
        expect(keys).toEqual([...keys].sort((a, b) => b - a));
      }
    }
  });

  test("AC-05-9 AC-05-11 A·B·C에 미충족·마감이 없다", () => {
    for (const { r } of results) {
      for (const e of [...r.groups.A, ...r.groups.B, ...r.groups.C]) {
        expect(e.verdict).not.toBe("ineligible");
        expect(e.recruit.status).not.toBe("closed");
      }
    }
  });

  test("AC-05-5 AC-05-14 AC-05-15 근거는 판정과 일치하고 확률 표현이 없다", () => {
    for (const { r } of results) {
      expect(r.notice).toContain("공식 운영기관");
      for (const e of flat(r)) {
        expect(e.sourceUrl).toMatch(/^https:/);
        expect(JSON.stringify(e.reasons)).not.toMatch(/확률|가능성|지금 신청|선정/);
        expect(e.reasons.notMet.length > 0).toBe(e.verdict === "ineligible");
        if (e.verdict === "eligible") expect(e.reasons.toCheck).toEqual([]);
        if (e.verdict === "needs_check") expect(e.reasons.toCheck.length, e.policyId).toBeGreaterThan(0);
        const met = e.conditions.filter((c) => c.state === "met" || c.state === "none").map((c) => c.label);
        for (const line of e.reasons.confirmed) expect(met.some((l) => line.startsWith(l)), line).toBe(true);
      }
    }
  });

  test("정보가 전혀 없으면 조건이 있는 정책은 조건 충족이 되지 않는다", () => {
    for (const e of flat(results[0]!.r)) {
      if (e.conditions.some((c) => c.state !== "none")) expect(e.verdict).not.toBe("eligible");
    }
  });

  test("결과가 없는 사례: 정책이 없거나 모두 미충족", () => {
    const none = match(u1(), [], ctx);
    expect(Object.values(none.groups).flat()).toEqual([]);
    expect(none.expansion.shortage?.policyCount).toBe(0);
    const all = match(u1(), [policyOf({ required: [lives("r", ["SEOUL"])] })], ctx);
    expect(Object.values(all.groups).flat()).toEqual([]);
  });
});

describe("다른 지역·확장", () => {
  test("AC-09-3 타 지역은 이용 가능이 확인된 것만 확장 결과에 표시", () => {
    const open = mockPolicy("M41");
    const closedRegion = policyOf({ categoryPrimary: "startup", required: [lives("r", ["GG-GWANGMYEONG"])] }, "Z");
    const p = u1({ residenceRegion: f("DAEGU"), employmentStatus: { status: "unknown" }, interests: ["culture"] });
    const r = match(p, [open, closedRegion], ctx);
    // 이용 가능이 확인된 M41만 나오고, 광명 거주자 한정(Z)은 나오지 않는다.
    expect(r.expansion.items).toEqual([{ policyId: "M41", step: "open_to_other_region" }]);
    expect(r.excluded.ineligible.map((e) => e.policyId)).toEqual(["Z"]);
    const q = u1({ residenceRegion: f("DAEGU"), interests: ["jobs"] });
    expect(match(q, [open], ctx).expansion.items.map((i) => i.policyId)).toEqual(["M41"]);
  });

  test("AC-05-9 확인되지 않은 지역 신호가 다르면 접힌 목록, 미충족 아님", () => {
    const e = evaluatePolicy(u1(), mockPolicy("M38"), ctx);
    expect([e.group, e.verdict]).toEqual(["other_region", "needs_check"]);
    expect(e.reasons.guidance).toContain("거주 요건을 공식 공고에서 확인해 주세요");
    expect(evaluatePolicy(u1(), mockPolicy("M39"), ctx).group).toBe("B");
  });

  test("전국 정책은 접힌 목록에 넣지 않는다", () => {
    expect(run(u1({ residenceRegion: f("DAEGU") }), { required: [nationwide("n")], situationTags: ["not_working"] }).group).toBe("A");
  });
});

// V-05: 기존 평가 사례(evals/cases/eligibility.jsonl)를 고치지 않고 표준 구조로 옮겨 실행한다.
describe("evals/cases/eligibility.jsonl", () => {
  const REGION: Record<string, string> = {
    "경기도": "GG", "경기도 안양시": "GG-ANYANG", "경기도 의왕시": "GG-UIWANG", "경기도 군포시": "GG-GUNPO", "서울특별시": "SEOUL",
  };
  const CATEGORY: Record<string, "jobs" | "housing" | "education"> = { "일자리 및 취업": "jobs", "주거": "housing", "교육": "education" };
  const KEYS = ["age", "region", "employment", "median_income_max_pct", "region_basis", "regions"];
  const cases = readFileSync(new URL("../../evals/cases/eligibility.jsonl", import.meta.url), "utf8")
    .split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));

  test.each(cases)("$id ($ref)", (c) => {
    const k = c.policy.conditions;
    expect(Object.keys(k).filter((key) => !KEYS.includes(key))).toEqual([]);
    const required = [
      ...(k.age ? [age("a", k.age[0], k.age[1])] : []),
      ...(k.region ? [lives("r", [REGION[k.region]!])] : []),
      ...(k.regions ? [lives("rs", k.regions.map((n: string) => REGION[n]!), {}, k.region_basis)] : []),
      ...(k.employment ? [cond("e", "employment", { employmentStatus: ["not_working"] })] : []),
      ...(k.median_income_max_pct ? [cond("m", "income", { basis: "household", method: "median_ratio", max: k.median_income_max_pct, year: 2026 })] : []),
      ...(c.policy.region_scope === "unknown" ? [cond("u", "region", { basis: "residence", scope: "unknown" })] : []),
      ...(c.policy.region_scope === undefined && !k.region && !k.regions ? [nationwide("n")] : []),
    ];
    const p = profile({
      age: f(c.profile.age as number),
      residenceRegion: f(REGION[c.profile.region]!),
      ...(c.profile.employment && { employmentStatus: f("not_working") }),
      interests: (c.profile.interests ?? []).map((i: string) => CATEGORY[i]!),
    });
    const e = run(p, {
      completeness: c.policy.completeness,
      categoryPrimary: CATEGORY[c.policy.category]!,
      required,
      ...(c.policy.recruit_status === "마감" && { apply: { periodType: "closed" } }),
    });
    const verdict = { "조건 충족": "eligible", "추가 확인 필요": "needs_check", "조건 미충족": "ineligible" } as const;
    if (c.expect.verdict) expect(e.verdict).toBe(verdict[c.expect.verdict as keyof typeof verdict]);
    if (c.expect.group) expect(e.group).toBe(c.expect.group === "제외" ? "excluded" : c.expect.group);
  });
});
