// 신청 자격 검증 (matching 2절). 규칙만 쓰며 알 수 없으면 항상 "추가 확인 필요"다.
// 맞춤도와 관심 분야를 읽지 않는다.
import { confirmed, type MoneyRange, type Profile } from "./model/profile.ts";
import type { Condition, ConditionNode, ConditionValue, Policy } from "./model/policy.ts";
import { matchRegion, type RegionDirectory } from "./region.ts";
import { effectiveCompleteness, usableForVerdict } from "./verification.ts";

export type ConditionState = "met" | "unmet" | "needs_check" | "none";
export type Verdict = "eligible" | "needs_check" | "ineligible";

export type ReasonCode =
  | "met" | "unmet" | "no_restriction"
  | "unverified" | "conflict" | "text_only" | "no_data"
  | "missing_input" | "imprecise_input" | "period_mismatch" | "basis_mismatch" | "no_reference_data"
  | "boundary_basis" | "extension_possible" | "upper_region_only" | "residence_period";

export type ConditionResult = {
  conditionId: string;
  kind: Condition["kind"];
  /** 사용자에게 보여줄 조건 이름 */
  label: string;
  role: "required" | "exclusion";
  state: ConditionState;
  reason: ReasonCode;
  /** 답을 받으면 판정이 달라질 수 있는 프로필 항목 */
  missingFields: string[];
  originalText: string | null;
  verificationLevel: number;
  /** 묶음이 이미 통과해 판정에 영향을 주지 않는 미충족 (OR의 다른 선택지) */
  alternative: boolean;
  /** 시간이 지나거나 상태가 바뀌면 충족할 수 있는 미충족 (matching 4.3) */
  changeable: boolean;
  notes: ("legacy_region_check_original" | "mock_reference_table")[];
  minAge?: number | undefined;
};

export type MedianIncomeTable = {
  /** 공식 고시 값인지. 아니면 가상 정책에만 적용한다. */
  official: boolean;
  source: string;
  rows: { year: number; householdSize: number; monthlyAmount: number }[];
};

export type EligibilityContext = { regions: RegionDirectory; medianIncome: MedianIncomeTable };

export type Eligibility = {
  verdict: Verdict;
  conditions: ConditionResult[];
  completeness: Policy["eligibility"]["completeness"];
};

type Outcome = {
  state: "met" | "unmet" | "needs_check";
  reason?: ReasonCode;
  missing?: string[];
  changeable?: boolean;
  notes?: ConditionResult["notes"];
};

const MET: Outcome = { state: "met" };
const UNMET: Outcome = { state: "unmet" };
const check = (reason: ReasonCode, ...missing: string[]): Outcome => ({ state: "needs_check", reason, missing });

/** 여러 하위 항목의 AND */
function all(parts: Outcome[]): Outcome {
  const unmet = parts.filter((p) => p.state === "unmet");
  if (unmet.length) return { state: "unmet", changeable: unmet.every((p) => p.changeable) };
  const unsure = parts.filter((p) => p.state === "needs_check");
  if (unsure.length) return { ...unsure[0]!, missing: unsure.flatMap((p) => p.missing ?? []) };
  return { state: "met", notes: parts.flatMap((p) => p.notes ?? []) };
}

function oneOf<T>(value: T | undefined, allowed: readonly T[], field: string, changeable = false): Outcome {
  if (value === undefined) return check("missing_input", field);
  return allowed.includes(value) ? MET : { state: "unmet", changeable };
}

function age(v: ConditionValue<"age">, p: Profile): Outcome {
  const a = confirmed(p.age);
  if (a === undefined) return check("missing_input", "age");
  if (v.basis !== "full_age") {
    const near = [v.min, v.max].some((b) => b !== undefined && Math.abs(a - b) <= 1);
    if (near) return check("boundary_basis");
  }
  if (v.min !== undefined && a < v.min) return { state: "unmet", changeable: true };
  if (v.max !== undefined && a > v.max) {
    return v.extendedMax !== undefined && a <= v.extendedMax ? check("extension_possible") : UNMET;
  }
  return MET;
}

const REGION_FIELD = {
  residence: "residenceRegion", workplace: "workplaceRegion", school: "schoolRegion", business: "businessRegion",
} as const;

function region(v: ConditionValue<"region">, p: Profile, ctx: EligibilityContext): Outcome {
  if (v.scope === "unknown") return check("no_data");
  if (v.scope === "nationwide") return MET;
  const field = REGION_FIELD[v.basis];
  const mine = confirmed(p[field]);
  if (mine === undefined) return check("missing_input", field);
  const m = matchRegion(ctx.regions, mine, v.regionCodes);
  const notes: ConditionResult["notes"] = m.viaLegacy ? ["legacy_region_check_original"] : [];
  if (m.state === "needs_check") return { ...check("upper_region_only", field), notes };
  if (m.state === "unmet") return { state: "unmet", notes };
  if (v.minResidenceMonths !== undefined) {
    const months = confirmed(p.residenceMonths);
    if (months === undefined) return check("residence_period", "residenceMonths");
    if (months < v.minResidenceMonths) return { state: "unmet", changeable: false };
  }
  return { state: "met", notes };
}

function employment(v: ConditionValue<"employment">, p: Profile): Outcome {
  const parts: Outcome[] = [];
  if (v.employmentStatus) {
    parts.push(oneOf(confirmed(p.employmentStatus), v.employmentStatus, "employmentStatus", true));
  }
  if (v.workTypes) {
    const mine = confirmed(p.workTypes);
    if (mine) parts.push(mine.some((t) => v.workTypes!.includes(t)) ? MET : UNMET);
    else if (confirmed(p.employmentStatus) === "not_working") parts.push(UNMET);
    else parts.push(check("missing_input", "workTypes"));
  }
  if (v.jobSeeking !== undefined) parts.push(oneOf(confirmed(p.jobSeeking), [v.jobSeeking], "jobSeeking"));
  if (v.startupPreparing !== undefined) {
    parts.push(oneOf(confirmed(p.startupPreparing), [v.startupPreparing], "startupPreparing"));
  }
  return all(parts);
}

function education(v: ConditionValue<"education">, p: Profile): Outcome {
  const parts: Outcome[] = [];
  if (v.highestEducation) parts.push(oneOf(confirmed(p.highestEducation), v.highestEducation, "highestEducation"));
  if (v.enrollmentStatus) {
    parts.push(oneOf(confirmed(p.enrollmentStatus), v.enrollmentStatus, "enrollmentStatus", true));
  }
  if (v.enrollmentLevel) parts.push(oneOf(confirmed(p.enrollmentLevel), v.enrollmentLevel, "enrollmentLevel"));
  return all(parts);
}

/** 사용자 구간 [min, max)가 조건 범위에 전부 들면 충족, 전부 벗어나면 미충족, 걸치면 확인 필요 */
function compareRange(r: { min: number; max: number | null }, v: ConditionValue<"income">): Outcome {
  const lo = r.min;
  // 원 단위 정수이므로 "미만"의 가장 큰 값은 max-1. "소득 없음"은 0 하나다.
  const hi = r.max === null ? Infinity : r.max === r.min ? r.min : r.max - 1;
  const cMin = v.min === undefined ? 0 : v.minInclusive ? v.min : v.min + 1;
  const cMax = v.max === undefined ? Infinity : v.maxInclusive ? v.max : v.max - 1;
  if (lo >= cMin && hi <= cMax) return MET;
  if (hi < cMin || lo > cMax) return UNMET;
  return check("imprecise_input", v.basis === "personal" ? "personalIncome" : "householdIncome");
}

function income(v: ConditionValue<"income">, p: Profile, policy: Policy, ctx: EligibilityContext): Outcome {
  const field = v.basis === "personal" ? "personalIncome" : "householdIncome";
  if (v.method === "health_premium") {
    const premium = confirmed(p.healthInsuranceMonthly);
    if (premium === undefined) return check("missing_input", "healthInsuranceMonthly");
    return compareRange({ min: premium, max: premium === 0 ? 0 : premium + 1 }, v);
  }
  // 세후 소득·소득인정액 등은 세전 입력으로 계산하지 않는다.
  if (v.taxBasis !== "pre_tax") return check("basis_mismatch", field);
  const range: MoneyRange | undefined = confirmed(p[field]);
  if (v.method === "amount") {
    if (!range) return check("missing_input", field);
    // 월 소득으로 연소득을(또는 반대로) 추정하지 않는다.
    return range.period === v.period ? compareRange(range, v) : check("period_mismatch", field);
  }
  // 기준 중위소득 비율: 가구 소득, 가구원 수, 해당 연도 기준값이 모두 있어야 계산한다.
  if (v.basis !== "household") return check("no_reference_data");
  const size = confirmed(p.householdSize);
  const missing = [...(range ? [] : [field]), ...(size === undefined ? ["householdSize"] : [])];
  if (!range || size === undefined) return check("missing_input", ...missing);
  if (range.period !== "monthly") return check("period_mismatch", field);
  const row = ctx.medianIncome.rows.find((r) => r.year === v.year && r.householdSize === size);
  if (!row || (!ctx.medianIncome.official && !policy.isMock)) return check("no_reference_data");
  const limit = (pct: number) => Math.floor((row.monthlyAmount * pct) / 100);
  const outcome = compareRange(range, {
    ...v,
    min: v.min === undefined ? undefined : limit(v.min),
    max: v.max === undefined ? undefined : limit(v.max),
  });
  return ctx.medianIncome.official ? outcome : { ...outcome, notes: ["mock_reference_table"] };
}

function household(v: ConditionValue<"household">, p: Profile): Outcome {
  const parts: Outcome[] = [];
  if (v.sizeMin !== undefined || v.sizeMax !== undefined) {
    const size = confirmed(p.householdSize);
    if (size === undefined) parts.push(check("missing_input", "householdSize"));
    else parts.push(size >= (v.sizeMin ?? 1) && size <= (v.sizeMax ?? Infinity) ? MET : UNMET);
  }
  if (v.types) parts.push(oneOf(confirmed(p.householdType), v.types, "householdType"));
  if (v.maritalStatus) parts.push(oneOf(confirmed(p.maritalStatus), v.maritalStatus, "maritalStatus"));
  return all(parts);
}

function evaluateValue(c: Condition, p: Profile, policy: Policy, ctx: EligibilityContext): Outcome {
  switch (c.kind) {
    case "age": return age(c.value!, p);
    case "region": return region(c.value!, p, ctx);
    case "employment": return employment(c.value!, p);
    case "education": return education(c.value!, p);
    case "income": return income(c.value!, p, policy, ctx);
    case "asset": {
      // 가구 자산은 입력 항목이 없어 개인 자산으로 대신하지 않는다.
      // 답해도 해결되지 않으므로 질문 대상으로 내지 않는다.
      if (c.value!.basis !== "personal") return check("no_reference_data");
      const mine = confirmed(p.assets);
      if (mine === undefined) return check("missing_input", "assets");
      return mine <= c.value!.max ? MET : UNMET;
    }
    case "household": return household(c.value!, p);
    case "housing": {
      const parts: Outcome[] = [];
      if (c.value!.types) parts.push(oneOf(confirmed(p.housingType), c.value!.types, "housingType"));
      if (c.value!.noHome !== undefined) parts.push(oneOf(confirmed(p.ownsNoHome), [c.value!.noHome], "ownsNoHome"));
      return all(parts);
    }
    case "other": return oneOf(confirmed(p.sensitive[c.value!.sensitiveKey]), [true], `sensitive.${c.value!.sensitiveKey}`);
  }
}

const KIND_LABEL: Record<Condition["kind"], string> = {
  age: "나이", region: "지역", employment: "취업 상태", education: "학력·재학", income: "소득",
  asset: "자산", household: "가구", housing: "주거", other: "기타 자격",
};
const BASIS_LABEL = { residence: "거주 지역", workplace: "근무 지역", school: "학교 소재지", business: "사업장 소재지" };

export function labelOf(c: Condition, role: ConditionResult["role"]): string {
  const name =
    c.kind === "region" && c.value ? BASIS_LABEL[c.value.basis]
    : c.kind === "income" && c.value ? (c.value.basis === "personal" ? "개인 소득" : "가구 소득")
    : KIND_LABEL[c.kind];
  return role === "exclusion" ? `제외 대상(${name})` : name;
}

function evaluateCondition(
  c: Condition, role: ConditionResult["role"], p: Profile, policy: Policy, ctx: EligibilityContext,
): ConditionResult {
  const base = {
    conditionId: c.id, kind: c.kind, label: labelOf(c, role), role, originalText: c.originalText,
    verificationLevel: c.verificationLevel, missingFields: [] as string[], changeable: false, alternative: false,
    notes: [] as ConditionResult["notes"],
    ...(c.kind === "age" && c.value?.min !== undefined && usableForVerdict(c) ? { minAge: c.value.min } : {}),
  };
  if (!usableForVerdict(c)) {
    const reason: ReasonCode =
      c.anomaly !== "none" ? "conflict"
      : c.constraintState === "unknown" ? "no_data"
      : c.constraintState === "text_only" ? "text_only"
      : "unverified";
    return { ...base, state: "needs_check", reason };
  }
  if (c.constraintState === "none") return { ...base, state: "none", reason: "no_restriction" };
  if (c.kind === "region" && c.value?.scope === "nationwide") return { ...base, state: "none", reason: "no_restriction" };

  const o = evaluateValue(c, p, policy, ctx);
  // 제외 조건: 해당하면 미충족, 해당하지 않으면 충족
  const state =
    role === "exclusion" && o.state !== "needs_check" ? (o.state === "met" ? "unmet" : "met") : o.state;
  return {
    ...base,
    state,
    reason: o.reason ?? (state === "unmet" ? "unmet" : "met"),
    missingFields: o.missing ?? [],
    changeable: role === "required" && state === "unmet" && (o.changeable ?? false),
    notes: o.notes ?? [],
  };
}

/** AND/OR 묶음의 3값 논리 (matching 2.2). "해당 조건 없음"은 충족으로 센다. */
function evaluateNode(
  node: ConditionNode, role: ConditionResult["role"], p: Profile, policy: Policy,
  ctx: EligibilityContext, out: ConditionResult[],
): "met" | "unmet" | "needs_check" {
  if ("allOf" in node || "anyOf" in node) {
    const children = "allOf" in node ? node.allOf : node.anyOf;
    const start = out.length;
    const states = children.map((n) => evaluateNode(n, role, p, policy, ctx, out));
    const [decisive, other] = "allOf" in node ? (["unmet", "met"] as const) : (["met", "unmet"] as const);
    // 제외 조건 묶음: 결과가 이미 "해당 안 함/해당"으로 뒤집혀 있으므로 AND와 OR가 바뀐다.
    const [d, o] = role === "exclusion" ? [other, decisive] : [decisive, other];
    const result = states.includes(d) ? d : states.includes("needs_check") ? "needs_check" : o;
    if (result === "met") for (const r of out.slice(start)) r.alternative ||= r.state === "unmet";
    return result;
  }
  const result = evaluateCondition(node, role, p, policy, ctx);
  out.push(result);
  return result.state === "none" ? "met" : result.state;
}

export function evaluateEligibility(profile: Profile, policy: Policy, ctx: EligibilityContext): Eligibility {
  const conditions: ConditionResult[] = [];
  const run = (nodes: ConditionNode[], role: ConditionResult["role"]) =>
    nodes.map((n) => evaluateNode(n, role, profile, policy, ctx, conditions));
  const states = [...run(policy.eligibility.required, "required"), ...run(policy.eligibility.exclusions, "exclusion")];
  const completeness = effectiveCompleteness(policy);
  const verdict: Verdict = states.includes("unmet")
    ? "ineligible"
    : states.includes("needs_check") || completeness !== "complete" || policy.anomaly !== "none"
      ? "needs_check"
      : "eligible";
  return { verdict, conditions, completeness };
}
