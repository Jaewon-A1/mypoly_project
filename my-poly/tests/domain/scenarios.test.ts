// matching-spec 7절 시나리오. T-23은 integration, T-71~75는 youthcenter 변환을 거쳐 ingestion에서 검증한다.
// T-39(AI 요약 실패)는 AI 상담 구현 전이라 검증하지 않는다.
import { describe, expect, test } from "vitest";
import { age, cond, lives, nationwide, notWorking, textOnly } from "../../data/mock/build.ts";
import { evaluatePolicy, match } from "../../src/domain/match.ts";
import { profileSchema } from "../../src/domain/model/profile.ts";
import { unknownRegionCodes } from "../../src/domain/region.ts";
import { applySourceChange } from "../../src/domain/verification.ts";
import { ctx, f, mockPolicy, policyOf, profile, run, U1, u1 } from "../helpers.ts";
import type { PolicySpec } from "../../data/mock/build.ts";

const youth = age("age", 19, 34);
const base: PolicySpec = { required: [youth, lives("region", ["GG"]), notWorking("job")], situationTags: ["not_working"] };
const median = cond("income", "income", { basis: "household", method: "median_ratio", max: 150, year: 2026 });
const state = (e: ReturnType<typeof run>, id: string) => e.conditions.find((c) => c.conditionId === id)?.state;

describe("7.1 정상 상황", () => {
  test("T-01 AC-04-1 AC-05-1 모두 충족하면 A", () => {
    const e = run(u1(), base);
    expect([e.verdict, e.group]).toEqual(["eligible", "A"]);
    expect(e.conditions.map((c) => c.state)).toEqual(["met", "met", "met"]);
    expect(e.reasons.confirmed).toHaveLength(3);
    expect(e.reasons.toCheck).toEqual([]);
  });

  test("T-02 AC-05-2 소득을 모르면 B이고 소득 확인을 안내", () => {
    const e = run(u1(), { ...base, required: [...base.required!, median] });
    expect([e.verdict, e.group]).toEqual(["needs_check", "B"]);
    expect(e.reasons.toCheck.join()).toContain("가구 소득");
  });

  test("T-03 AC-05-8 관심 밖 분야는 C", () => {
    const e = run(u1(), { categoryPrimary: "culture", required: [youth, nationwide("n")] });
    expect([e.verdict, e.group]).toEqual(["eligible", "C"]);
  });

  test("T-04 AC-05-3 AC-05-10 모집 예정은 D이며 시작일 표시", () => {
    const e = run(u1(), { ...base, apply: { periodType: "fixed", start: "2027-03-01", end: "2027-03-31" } });
    expect([e.verdict, e.group, e.recruit.status]).toEqual(["eligible", "D", "upcoming"]);
    expect(e.reasons.guidance).toContain("2027-03-01부터 신청할 수 있어요");
  });

  test("T-05 AC-05-10 연령 하한 미달은 D, 일정은 만들지 않음", () => {
    const e = run(u1(), { required: [age("age", 27)] });
    expect([e.verdict, e.group]).toEqual(["ineligible", "D"]);
    expect(e.reasons.notMet).toContain("만 27세부터 신청할 수 있어요");
    expect(e.reasons.guidance).not.toContain("지금 신청 가능");
  });

  test("T-06 AC-05-9 다른 지역 한정은 추천 제외", () => {
    const e = run(u1(), { required: [lives("region", ["SEOUL"])] });
    expect([e.verdict, e.group, e.excludedReason]).toEqual(["ineligible", "excluded", "ineligible"]);
  });

  test("T-07 연령 상한 초과는 D가 아니다", () => {
    const e = run(u1(), { required: [age("age", 19, 24)] });
    expect([e.verdict, e.group]).toEqual(["ineligible", "excluded"]);
  });

  test("T-08 AC-03-2 AC-03-4 관심 분야 미선택은 평가에서 제외하고 환산", () => {
    const e = run(u1({ interests: [] }), base);
    expect(e.fit.skipped).toContain("interest");
    expect(e.fit.parts).not.toHaveProperty("interest");
    expect(e.group).toBe("A");
  });
});

describe("7.2 예외·경계", () => {
  test("T-11 상한과 같은 나이는 충족, 하한 경계 포함", () => {
    for (const [value, expected] of [[18, "unmet"], [19, "met"], [34, "met"], [35, "unmet"]] as const) {
      expect(state(run(u1({ age: f(value) }), { required: [youth] }), "age"), String(value)).toBe(expected);
    }
  });

  test("T-12 병역 연장 범위는 미충족이 아니라 확인 필요", () => {
    const spec = { required: [age("age", 19, 34, {}, { extendedMax: 40 })] };
    expect(state(run(u1({ age: f(35) }), spec), "age")).toBe("needs_check");
    expect(state(run(u1({ age: f(41) }), spec), "age")).toBe("unmet");
  });

  test("T-13 AC-04-2 완전성 partial이면 조건 충족이 아니다", () => {
    expect(run(u1(), { ...base, completeness: "partial" }).verdict).toBe("needs_check");
  });

  test("T-14 AC-04-5 제한 없음 확인은 해당 조건 없음, 정보 없음은 확인 필요", () => {
    const none = cond("income", "income", { basis: "personal", method: "amount", max: 1, period: "monthly" }, { constraintState: "none" });
    expect(run(u1(), { required: [none] }).conditions[0]!.state).toBe("none");
    const unknown = cond("income", "income", { basis: "personal", method: "amount", max: 1, period: "monthly" }, { constraintState: "unknown" });
    expect(run(u1(), { required: [unknown] }).conditions[0]!.state).toBe("needs_check");
  });

  test("T-15 '거주 또는 재학'에서 거주지가 달라도 미충족 확정 안 함", () => {
    const e = run(u1(), { required: [{ anyOf: [lives("home", ["SEOUL"]), lives("school", ["SEOUL"], {}, "school")] }] });
    expect(e.verdict).toBe("needs_check");
  });

  test("T-16 AC-04-3 서술형 제외 조건은 확인 필요, B", () => {
    const e = run(u1(), { ...base, completeness: "partial", exclusions: [textOnly("ex", "[가상] 유사 사업 수혜자 제외")] });
    expect([e.verdict, e.group, state(e, "ex")]).toEqual(["needs_check", "B", "needs_check"]);
  });

  test("T-17 AC-05-11 마감 정책은 A~D가 아니다", () => {
    const e = run(u1(), { ...base, apply: { periodType: "fixed", start: "2026-01-01", end: "2026-12-06" } });
    expect([e.group, e.excludedReason, e.recruit.status]).toEqual(["excluded", "closed", "closed"]);
  });

  test("T-18 AC-05-11 EX-05-2 신청 기간이 없으면 확인 불가, '지금 신청 가능' 없음", () => {
    const e = run(u1(), { ...base, apply: { periodType: "unknown" } });
    expect(e.recruit.status).toBe("unknown");
    expect(e.reasons.guidance).toContain("모집 여부를 공식 안내에서 확인해 주세요");
    expect(JSON.stringify(e.reasons)).not.toContain("지금 신청");
  });

  test("T-19 AC-16-3 자동 추출 조건상 미충족은 확인 필요", () => {
    const e = run(u1({ age: f(50) }), { completeness: "partial", required: [age("age", 19, 34, { verificationLevel: 2, structuredBy: "ai" })] });
    expect([e.verdict, e.conditions[0]!.reason]).toEqual(["needs_check", "unverified"]);
  });

  test("T-20 출처 간 연령 상한 충돌은 확인 필요, conflict", () => {
    const merged = mockPolicy("B07");
    expect(merged.anomaly).toBe("conflict");
    const e = evaluatePolicy(u1({ age: f(32) }), merged, ctx);
    expect([e.verdict, e.conditions.find((c) => c.kind === "age")!.reason]).toEqual(["needs_check", "conflict"]);
  });

  test("T-21 AC-09-1 AC-09-2 A+B 0건이면 확장하되 판정은 같다", () => {
    const policies = [
      policyOf({ categoryPrimary: "culture", required: [nationwide("n")] }, "X1"),
      policyOf({ categoryPrimary: "education", required: [youth] }, "X2"),
      policyOf({ required: [lives("r", ["SEOUL"])] }, "X3"),
    ];
    const r = match(u1(), policies, ctx);
    expect([r.groups.A.length, r.groups.B.length, r.expansion.applied]).toEqual([0, 0, true]);
    expect(r.expansion.items).toEqual([
      { policyId: "X1", step: "nationwide" },
      { policyId: "X2", step: "related_category" },
    ]);
    const all = [...Object.values(r.groups).flat(), ...Object.values(r.excluded).flat()];
    for (const e of all) expect(e).toEqual(evaluatePolicy(u1(), policies.find((p) => p.id === e.policyId)!, ctx));
    expect(r.expansion.items.map((i) => i.policyId)).not.toContain("X3");
  });

  test("T-22 AC-09-4 EX-05-1 확장 후에도 0건이면 부족 사실과 기준일 안내", () => {
    const r = match(u1(), [policyOf({ required: [lives("r", ["SEOUL"])] })], ctx);
    expect(r.expansion.items).toEqual([]);
    expect(r.expansion.shortage).toEqual({ message: "현재 확인된 정책이 많지 않아요", dataAsOf: "2026-12-01", policyCount: 1 });
  });

  test("T-24 AC-04-6 맞춤도가 높아도 거주지 미충족이면 제외", () => {
    const e = run(u1(), { ...base, required: [youth, lives("region", ["SEOUL"]), notWorking("job")] });
    expect(e.fit.score).toBeGreaterThanOrEqual(60);
    expect([e.verdict, e.group]).toEqual(["ineligible", "excluded"]);
  });

  test("T-25 AC-02-2 '잘 모르겠어요'는 모두 확인 필요", () => {
    const dontKnow = { status: "unknown" as const };
    const p = profile({ age: dontKnow, residenceRegion: dontKnow, employmentStatus: dontKnow });
    const e = run(p, base);
    expect(e.conditions.map((c) => c.state)).toEqual(["needs_check", "needs_check", "needs_check"]);
  });
});

describe("7.3 자연어 입력·추가 질문 (규칙 부분)", () => {
  test("T-31 AC-04-4 같은 확정 값은 입력 방식과 무관하게 같은 결과", () => {
    const edited = <T>(value: T) => ({ status: "confirmed" as const, origin: "edit" as const, value });
    const spec = { ...base, required: [...base.required!, median] };
    const counsel = profile({ age: edited(25), residenceRegion: edited("GG-ANYANG"), employmentStatus: edited("not_working"), interests: ["jobs"] });
    expect(run(counsel, spec)).toEqual(run(u1(), spec));
  });

  test("T-32 AC-12-3 확인 전 추출값은 미충족 근거가 아니다", () => {
    const p = u1({ residenceRegion: { status: "unconfirmed", origin: "text", value: "SEOUL" } });
    expect(run(p, base).verdict).toBe("needs_check");
  });

  test("T-33 AC-11-2 추론한 필요는 점수를 바꾸지 않고 C와 추정 표시", () => {
    const spec: PolicySpec = { categoryPrimary: "housing", required: [lives("r", ["GG"])] };
    const p = profile({ residenceRegion: f("GG-ANYANG"), interests: ["culture"] });
    const q = profile({ ...p, inferredNeeds: ["housing"] });
    const [without, withNeed] = [run(p, spec), run(q, spec)];
    expect(withNeed.fit.score).toBe(without.fit.score);
    expect([without.group, withNeed.group]).toEqual(["excluded", "C"]);
    expect(withNeed.reasons.connection.join()).toContain("추정");
  });

  test("T-34 나이가 없으면 확인 필요이며 나이를 먼저 확인할 항목으로", () => {
    const p = profile({ residenceRegion: f("GG-ANYANG"), employmentStatus: f("not_working"), interests: ["jobs"] });
    const r = match(p, [policyOf({ ...base, required: [...base.required!, median] })], ctx);
    expect(r.groups.B[0]!.verdict).toBe("needs_check");
    expect(r.expansion.fieldsToCheck[0]).toBe("age");
  });

  test("AC-08-4 건너뛴 항목은 다시 확인 대상으로 내지 않는다", () => {
    const p = u1({ householdIncome: { status: "skipped" } });
    const r = match(p, [policyOf({ ...base, required: [...base.required!, median] })], ctx);
    expect(r.expansion.fieldsToCheck).toEqual(["householdSize"]);
  });

  test("T-35 상황·관심·목표가 없으면 점수 없음, A·B 없음", () => {
    const r = match(profile({ age: f(25), residenceRegion: f("GG-ANYANG") }), [policyOf({ required: [youth] })], ctx);
    expect(r.groups.C[0]!.fit.score).toBeNull();
    expect([r.groups.A.length, r.groups.B.length]).toEqual([0, 0]);
  });

  test("T-36 AC-08-2 답변으로 소득이 확인되면 B에서 A", () => {
    const spec = { ...base, required: [...base.required!, median] };
    expect(run(u1(), spec).group).toBe("B");
    const answered = u1({ householdSize: f(1), householdIncome: f({ min: 0, max: 0, period: "monthly" as const }) });
    expect(run(answered, spec).group).toBe("A");
  });

  test("T-37 답변으로 미충족이 확인되면 제외하고 사유 표시", () => {
    const p = u1({ householdSize: f(1), householdIncome: f({ min: 5_000_000, max: null, period: "monthly" as const }) });
    const e = run(p, { ...base, required: [...base.required!, median] });
    expect(e.group).toBe("excluded");
    expect(e.reasons.notMet).toEqual(["가구 소득 조건이 맞지 않아요"]);
  });

  test("T-38 AC-15-1 AC-15-4 민감 조건은 직접 답하기 전까지 확인 필요", () => {
    const spec = { required: [cond("d", "other", { sensitiveKey: "disability" })] };
    expect(run(u1(), spec).verdict).toBe("needs_check");
    expect(profileSchema.safeParse({ sensitive: { disability: { status: "confirmed", origin: "edit", value: true } } }).success).toBe(false);
    const answered = u1({ sensitive: { disability: { status: "confirmed", origin: "answer", value: true } } });
    expect(run(answered, spec).verdict).toBe("eligible");
    expect(run(answered, spec).fit).toEqual(run(u1(), spec).fit);
  });
});

describe("7.4 지역 조건", () => {
  const regionState = (user: string, targets: string[]) =>
    run(u1({ residenceRegion: f(user) }), { required: [lives("r", targets)] }).conditions[0]!;

  test("T-41 도 대상에 시 거주자는 충족", () => expect(regionState("GG-ANYANG", ["GG"]).state).toBe("met"));
  test("T-42 복수 지역 어디에도 없으면 미충족", () =>
    expect(regionState("GG-UIWANG", ["GG-ANYANG", "GG-GUNPO"]).state).toBe("unmet"));
  test("T-43 전국 명시는 해당 조건 없음", () =>
    expect(run(u1(), { required: [nationwide("n")] }).conditions[0]!.state).toBe("none"));
  test("T-44 지역 코드 누락은 운영기관 소재지로 추정하지 않음", () => {
    const e = evaluatePolicy(u1(), mockPolicy("M34"), ctx);
    expect(e.conditions[0]!.state).toBe("needs_check");
  });
  test("T-45 상위 지역만 입력하면 확인 필요", () =>
    expect(regionState("GG-SUWON", ["GG-SUWON-JANGAN"]).state).toBe("needs_check"));
  test("T-46 AC-04-9 근무지 조건을 거주지로 대신하지 않음", () => {
    const e = run(u1({ residenceRegion: f("SEOUL") }), { required: [lives("w", ["SEOUL"], {}, "workplace")] });
    expect([e.conditions[0]!.state, e.conditions[0]!.missingFields]).toEqual(["needs_check", ["workplaceRegion"]]);
  });
  test("T-47 '거주 또는 재직'은 거주만으로 충족", () => {
    const e = evaluatePolicy(u1(), mockPolicy("M19"), ctx);
    expect(e.conditions.find((c) => c.conditionId === "M19-home")!.state).toBe("met");
    // 서술형 제외 조건 때문에 정책 판정은 확인 필요
    expect(e.verdict).toBe("needs_check");
  });
  test("T-48 옛 지역에 완전히 포함되면 충족, 원문 확인 안내", () => {
    expect(regionState("JG-GWANGSAN", ["OLD-GWANGJU"]).state).toBe("met");
    const e = evaluatePolicy(u1({ residenceRegion: f("JG-GWANGSAN") }), mockPolicy("M36"), ctx);
    expect(e.reasons.guidance).toContain("행정구역 개편 전 기준이라 공고 원문을 확인해 주세요");
  });
  test("T-49 통합시의 옛 범위 밖은 미충족", () => expect(regionState("JG-SUNCHEON", ["OLD-GWANGJU"]).state).toBe("unmet"));
  test("T-50 일부만 겹치면 확인 필요", () =>
    expect(regionState("INCHEON-JEMULPO", ["OLD-INCHEON-JUNG"]).state).toBe("needs_check"));
  test("T-51 대응표에 없는 코드만 있으면 확인 필요, 미대응 코드 식별", () => {
    expect(regionState("GG-ANYANG", ["ZZ-999"]).state).toBe("needs_check");
    expect(regionState("GG-ANYANG", ["SEOUL", "ZZ-999"]).state).toBe("needs_check");
    expect(unknownRegionCodes(ctx.regions, ["SEOUL", "ZZ-999"])).toEqual(["ZZ-999"]);
  });
});

describe("7.5 검증 수준·모집 상태", () => {
  test("T-61 AC-16-6 L3로만 모두 충족이면 A가 아니라 B", () => {
    const e = evaluatePolicy(u1(), mockPolicy("M32"), ctx);
    expect([e.verdict, e.group]).toEqual(["needs_check", "B"]);
  });
  test("T-62 L4라도 사용자와 다르면 미충족", () =>
    expect(evaluatePolicy(u1({ employmentStatus: f("working") }), mockPolicy("M33"), ctx).verdict).toBe("ineligible"));
  test("T-63 AC-16-4 AC-16-7 원문이 바뀌면 검증 해제와 재검수 표시", () => {
    const before = mockPolicy("M33");
    expect(applySourceChange(before, { "MOCK-A:M33-age": "h-M33-age" })).toBe(before);
    const after = applySourceChange(before, { "MOCK-A:M33-age": "changed" });
    expect([after.review.status, after.eligibility.completeness]).toEqual(["needs_rereview", "partial"]);
    expect(evaluatePolicy(u1({ age: f(50) }), after, ctx).verdict).toBe("needs_check");
    expect(evaluatePolicy(u1(), after, ctx).group).toBe("B");
  });
  test("T-64 T-65 충돌 상태의 연령·지역 조건은 비교하지 않음", () => {
    const e = run(u1({ age: f(50), residenceRegion: f("SEOUL") }), {
      completeness: "partial",
      required: [age("a", 19, 34, { anomaly: "conflict" }), lives("r", ["DAEGU"], { anomaly: "conflict" })],
    });
    expect(e.conditions.map((c) => [c.state, c.reason])).toEqual([["needs_check", "conflict"], ["needs_check", "conflict"]]);
    expect(e.verdict).toBe("needs_check");
  });
  test("T-66 단위를 모르는 소득 금액은 비교하지 않음", () => {
    const p = u1({ personalIncome: f({ min: 90_000_000, max: null, period: "monthly" as const }) });
    const e = run(p, { completeness: "partial", required: [textOnly("i", "[가상] 소득 0~5000", "income")] });
    expect(e.conditions[0]!.state).toBe("needs_check");
  });
  test("T-67 OR와 제외 조건은 각각 판정", () => {
    const spec: PolicySpec = {
      required: [{ anyOf: [lives("home", ["GG-ANYANG"]), lives("work", ["GG-ANYANG"], {}, "workplace")] }],
      exclusions: [cond("student", "education", { enrollmentStatus: ["enrolled"] })],
    };
    expect(run(u1({ enrollmentStatus: f("not_enrolled") }), spec).verdict).toBe("eligible");
    expect(run(u1({ enrollmentStatus: f("enrolled") }), spec).verdict).toBe("ineligible");
    expect(run(u1(), spec).verdict).toBe("needs_check");
  });
  test("제외 조건 묶음: AND는 모두 해당할 때만, OR는 하나만 해당해도 제외", () => {
    const parts = [cond("s", "education", { enrollmentStatus: ["enrolled"] }), cond("w", "employment", { employmentStatus: ["working"] })];
    const one = u1({ enrollmentStatus: f("enrolled") }); // 재학, 미취업
    expect(run(one, { exclusions: [{ allOf: parts }] }).verdict).toBe("eligible");
    expect(run(one, { exclusions: [{ anyOf: parts }] }).verdict).toBe("ineligible");
  });
  test("T-68 AC-05-17 기간이 지났고 추가 모집 문구만 있으면 확인 불가", () => {
    const e = evaluatePolicy(u1(), mockPolicy("M27"), ctx);
    expect([e.recruit.status, e.recruit.notices]).toEqual(["unknown", ["check_official"]]);
  });
  test("T-69 AC-05-17 기간 안 선착순은 모집 중, 조기 마감 안내", () => {
    const e = evaluatePolicy(u1(), mockPolicy("M26"), ctx);
    expect(e.recruit.status).toBe("open");
    expect(e.reasons.guidance).toContain("조기 마감될 수 있어요");
  });
  test("T-70 AC-05-16 A가 없어도 B를 확인할 것이 적은 순으로, 기준 불변", () => {
    const partial = (id: string, extra: number) =>
      policyOf({
        completeness: "partial", situationTags: ["not_working"],
        required: Array.from({ length: extra }, (_, i) => textOnly(`${id}-${i}`, "[가상] 확인")),
      }, id);
    const r = match(u1(), [partial("Y2", 2), partial("Y1", 1)], ctx);
    expect(r.groups.A).toEqual([]);
    expect(r.groups.B.map((e) => [e.policyId, e.verdict])).toEqual([["Y1", "needs_check"], ["Y2", "needs_check"]]);
  });
});

describe("추천 근거의 정확성", () => {
  test("통과한 OR 묶음의 다른 선택지는 미충족 사유가 아니며 D 분류를 막지 않는다", () => {
    const spec: PolicySpec = {
      required: [age("age", 27), { anyOf: [lives("home", ["SEOUL"]), lives("work", ["GG-ANYANG"], {}, "workplace")] }],
    };
    const e = run(u1({ workplaceRegion: f("GG-ANYANG") }), spec);
    expect([e.verdict, e.group]).toEqual(["ineligible", "D"]);
    expect(e.reasons.notMet).toEqual(["만 27세부터 신청할 수 있어요"]);
  });

  test("D의 변화 가능 조건은 연령 하한·취업 상태·재학 상태뿐이다 (matching 4.3)", () => {
    const group = (value: object, kind: "employment" | "education", over = {}) =>
      run(u1(over), { required: [cond("c", kind, value)] }).group;
    expect(group({ employmentStatus: ["working"] }, "employment")).toBe("D");
    expect(group({ enrollmentStatus: ["enrolled"] }, "education", { enrollmentStatus: f("not_enrolled") })).toBe("D");
    expect(group({ workTypes: ["freelancer"] }, "employment")).toBe("excluded");
    expect(group({ startupPreparing: true }, "employment", { startupPreparing: f(false) })).toBe("excluded");
  });

  test("제외 조건은 해당 여부로 설명한다", () => {
    const spec: PolicySpec = { exclusions: [cond("s", "education", { enrollmentStatus: ["enrolled"] })] };
    expect(run(u1({ enrollmentStatus: f("not_enrolled") }), spec).reasons.confirmed).toEqual(["제외 대상(학력·재학)에 해당하지 않아요"]);
    expect(run(u1({ enrollmentStatus: f("enrolled") }), spec).reasons.notMet).toEqual(["제외 대상(학력·재학)에 해당해요"]);
  });

  test("정책이 stale이면 모든 조건이 맞아도 확인 사유를 알린다", () => {
    const e = run(u1(), { ...base, anomaly: "stale" });
    expect(e.verdict).toBe("needs_check");
    expect(e.reasons.toCheck).toEqual(["출처 정보가 서로 다르거나 오래되어 공식 공고 확인이 필요해요"]);
  });

  test("AC-04-7 맞춤도는 항목별 점수와 이유를 가진다", () => {
    const e = run(u1(), base);
    expect(e.fit.parts).toEqual({ situation: 30, interest: 30, region: 13 });
    expect(e.fit.skipped).toEqual(["goal"]);
    expect(e.reasons.connection).toEqual(["지금 상황을 대상으로 하는 정책이에요", "관심 분야 '일자리 및 취업' 정책이에요"]);
  });
});

describe("U1 기본값", () => {
  test("AC-02-1 필수 세 가지만으로 매칭이 동작", () => {
    expect(match(profile({ age: U1.age, residenceRegion: U1.residenceRegion, employmentStatus: U1.employmentStatus }), [policyOf(base)], ctx).groups.A).toHaveLength(1);
  });
});
