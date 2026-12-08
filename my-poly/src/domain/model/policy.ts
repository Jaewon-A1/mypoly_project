// 정책·신청 자격 조건·검증 수준 모델 (data-schema 2~6, policy-processing 3).
import { z } from "zod";
import { GOALS } from "../config.ts";
import {
  categorySchema, dateSchema, EMPLOYMENT_STATUS, ENROLLMENT_LEVEL, ENROLLMENT_STATUS, HIGHEST_EDUCATION,
  HOUSEHOLD_TYPES, HOUSING_TYPES, httpUrlSchema, MARITAL_STATUS, REGION_BASIS, SENSITIVE_KEYS, WORK_TYPES,
} from "./common.ts";

const money = z.number().int().nonnegative();
const ordered = (min?: number, max?: number) => min === undefined || max === undefined || min <= max;
const some = (o: Record<string, unknown>) => Object.values(o).some((v) => v !== undefined);

const ageValue = z
  .strictObject({
    min: z.number().int().min(0).max(120).optional(),
    max: z.number().int().min(0).max(120).optional(),
    /** full_age 외의 기준은 경계값을 만 나이만으로 확정하지 않는다. */
    basis: z.enum(["full_age", "birth_year", "reference_date"]).default("full_age"),
    /** 병역 등으로 상한이 늘 수 있는 경우의 최대 나이 */
    extendedMax: z.number().int().max(120).optional(),
  })
  .refine((v) => (v.min !== undefined || v.max !== undefined) && ordered(v.min, v.max), "연령 범위 오류");

const regionValue = z
  .strictObject({
    basis: z.enum(REGION_BASIS),
    scope: z.enum(["nationwide", "restricted", "unknown"]),
    regionCodes: z.array(z.string()).default([]),
    minResidenceMonths: z.number().int().positive().optional(),
  })
  .refine((v) => (v.scope === "restricted") === v.regionCodes.length > 0, "지역 범위와 코드 불일치");

const employmentValue = z
  .strictObject({
    employmentStatus: z.array(z.enum(EMPLOYMENT_STATUS)).min(1).optional(),
    workTypes: z.array(z.enum(WORK_TYPES)).min(1).optional(),
    jobSeeking: z.boolean().optional(),
    startupPreparing: z.boolean().optional(),
  })
  .refine(some, "빈 조건");

const educationValue = z
  .strictObject({
    highestEducation: z.array(z.enum(HIGHEST_EDUCATION)).min(1).optional(),
    enrollmentStatus: z.array(z.enum(ENROLLMENT_STATUS)).min(1).optional(),
    enrollmentLevel: z.array(z.enum(ENROLLMENT_LEVEL)).min(1).optional(),
  })
  .refine(some, "빈 조건");

const incomeValue = z
  .strictObject({
    basis: z.enum(["personal", "household"]),
    method: z.enum(["amount", "median_ratio", "health_premium"]),
    /** amount·health_premium은 원, median_ratio는 %. 양끝 포함 여부를 따로 둔다. */
    min: money.optional(),
    max: money.optional(),
    minInclusive: z.boolean().default(true),
    maxInclusive: z.boolean().default(true),
    period: z.enum(["monthly", "annual"]).optional(),
    /** 정책의 산정 기준. 사용자 입력은 월평균 세전 소득이다 (D-50). */
    taxBasis: z.enum(["pre_tax", "after_tax", "recognized"]).default("pre_tax"),
    /** 기준 중위소득 적용 연도 */
    year: z.number().int().min(2000).max(2100).optional(),
  })
  .refine((v) => (v.min !== undefined || v.max !== undefined) && ordered(v.min, v.max), "소득 범위 오류")
  .refine((v) => v.method !== "amount" || v.period !== undefined, "금액 조건에는 기간(월/연)이 필요함");

const assetValue = z.strictObject({ basis: z.enum(["personal", "household"]), max: money });
const householdValue = z
  .strictObject({
    sizeMin: z.number().int().positive().optional(),
    sizeMax: z.number().int().positive().optional(),
    types: z.array(z.enum(HOUSEHOLD_TYPES)).min(1).optional(),
    maritalStatus: z.array(z.enum(MARITAL_STATUS)).min(1).optional(),
  })
  .refine((v) => some(v) && ordered(v.sizeMin, v.sizeMax), "가구 조건 오류");
const housingValue = z
  .strictObject({ types: z.array(z.enum(HOUSING_TYPES)).min(1).optional(), noHome: z.boolean().optional() })
  .refine(some, "빈 조건");
const otherValue = z.strictObject({ sensitiveKey: z.enum(SENSITIVE_KEYS) });

export const VALUE_SCHEMAS = {
  age: ageValue, region: regionValue, employment: employmentValue, education: educationValue,
  income: incomeValue, asset: assetValue, household: householdValue, housing: housingValue, other: otherValue,
} as const;
export type ConditionKind = keyof typeof VALUE_SCHEMAS;
export type ConditionValue<K extends ConditionKind> = z.infer<(typeof VALUE_SCHEMAS)[K]>;

export const evidenceSchema = z.strictObject({
  sourceId: z.string(),
  sourceField: z.string(),
  quote: z.string().min(1),
  sourceHash: z.string().min(1),
});

const conditionBase = {
  id: z.string().min(1),
  /** none=제한 없음 확인 / specified / text_only=서술형 / unknown=정보 없음 */
  constraintState: z.enum(["none", "specified", "text_only", "unknown"]),
  originalText: z.string().nullable().default(null),
  structuredBy: z.enum(["source", "rule", "ai", "manual"]),
  verificationLevel: z.number().int().min(0).max(4),
  /** L1 값의 뜻이 공식 코드표 등으로 확인되었는가 */
  meaningConfirmed: z.boolean().default(false),
  assumed: z.boolean().default(false),
  anomaly: z.enum(["none", "conflict", "stale", "unavailable"]).default("none"),
  evidence: z.array(evidenceSchema).default([]),
};

// 값 스키마를 인자로 받아야 kind별로 타입이 좁혀진다.
const withKind = <K extends ConditionKind, V extends z.ZodType>(kind: K, value: V) =>
  z.strictObject({ ...conditionBase, kind: z.literal(kind), value: value.optional() });

export const conditionSchema = z
  .discriminatedUnion("kind", [
    withKind("age", ageValue), withKind("region", regionValue), withKind("employment", employmentValue),
    withKind("education", educationValue), withKind("income", incomeValue), withKind("asset", assetValue),
    withKind("household", householdValue), withKind("housing", housingValue), withKind("other", otherValue),
  ])
  .superRefine((c, ctx) => {
    if (c.constraintState === "specified" && !c.value) {
      ctx.addIssue({ code: "custom", path: ["value"], message: "specified는 값이 필요함" });
    }
    // AC-16-1: 판정에 영향을 줄 수 있는 구조화 조건에는 원문 근거가 있어야 한다.
    if ((c.constraintState === "specified" || c.constraintState === "none") && c.evidence.length === 0) {
      ctx.addIssue({ code: "custom", path: ["evidence"], message: "원문 근거가 필요함" });
    }
  });
export type Condition = z.infer<typeof conditionSchema>;

export type ConditionNode = Condition | { allOf: ConditionNode[] } | { anyOf: ConditionNode[] };
export const conditionNodeSchema: z.ZodType<ConditionNode> = z.lazy(() =>
  z.union([
    conditionSchema,
    z.strictObject({ allOf: z.array(conditionNodeSchema).min(1) }),
    z.strictObject({ anyOf: z.array(conditionNodeSchema).min(1) }),
  ]),
);

export function leaves(nodes: ConditionNode[]): Condition[] {
  return nodes.flatMap((n) => ("allOf" in n ? leaves(n.allOf) : "anyOf" in n ? leaves(n.anyOf) : [n]));
}

export const applyInfoSchema = z.strictObject({
  periodType: z.enum(["fixed", "always", "closed", "unknown"]),
  start: dateSchema.nullable().default(null),
  end: dateSchema.nullable().default(null),
  /** 마감 시각 HH:MM (Asia/Seoul) */
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().default(null),
  text: z.string().nullable().default(null),
  firstCome: z.boolean().default(false),
  budgetLimited: z.boolean().default(false),
  extensionMentioned: z.boolean().default(false),
  multipleRounds: z.boolean().default(false),
  /** 공식 연장 공고로 확인한 새 마감일 */
  extendedEnd: dateSchema.nullable().default(null),
});
export type ApplyInfo = z.infer<typeof applyInfoSchema>;

export const reviewSchema = z.strictObject({
  status: z.enum(["not_reviewed", "in_review", "done", "held", "needs_rereview"]),
  reviewedAt: dateSchema.nullable().default(null),
  reviewerRoleId: z.string().nullable().default(null),
  reason: z.string().nullable().default(null),
});

export const policySchema = z
  .strictObject({
    id: z.string().min(1),
    isMock: z.boolean(),
    type: z.enum(["policy", "program", "space"]).default("policy"),
    title: z.string().min(1),
    summary: z.string().nullable().default(null),
    benefitText: z.string().nullable().default(null),
    categoryPrimary: categorySchema,
    categoriesSecondary: z.array(categorySchema).default([]),
    /** 원문이 대상으로 명시한 상황 (맞춤도용) */
    situationTags: z.array(z.enum(["not_working", "working", "job_seeking", "student", "startup"])).default([]),
    goalTags: z.array(z.enum(GOALS)).default([]),
    audience: z.enum(["youth", "general"]).default("youth"),
    delivery: z.enum(["online", "in_person", "mixed", "unknown"]).default("unknown"),
    /** 타 지역 거주자 이용이 원문에서 확인된 프로그램의 소재 지역 */
    openToOtherRegionsFrom: z.string().nullable().default(null),
    /** 뜻이 확인되지 않은 지역 신호. 자격 판정에 쓰지 않는다 (D-33). */
    regionSignal: z.array(z.string()).default([]),
    apply: applyInfoSchema,
    applyMethod: z.string().nullable().default(null),
    documents: z.string().nullable().default(null),
    operatorName: z.string().nullable().default(null),
    contact: z.string().nullable().default(null),
    sourceUrl: httpUrlSchema,
    applyUrl: httpUrlSchema.nullable().default(null),
    sourceRefs: z.array(z.strictObject({ sourceId: z.string(), externalId: z.string().min(1) })).min(1),
    // 범위는 DB 열 타입(smallint, integer)의 한계다. 넘는 값은 DB 오류 로그에 남기 전에 여기서 거절한다 (KI-51).
    programYear: z.number().int().min(-32768).max(32767).nullable().default(null),
    round: z.number().int().min(-2147483648).max(2147483647).nullable().default(null),
    collectedAt: dateSchema,
    verifiedAt: dateSchema,
    anomaly: z.enum(["none", "conflict", "stale", "unavailable"]).default("none"),
    eligibility: z.strictObject({
      completeness: z.enum(["complete", "partial", "unknown"]),
      required: z.array(conditionNodeSchema).default([]),
      exclusions: z.array(conditionNodeSchema).default([]),
      /** 우대 조건. 판정에 반영하지 않는다. */
      preferences: z.array(z.string()).default([]),
    }),
    review: reviewSchema,
  })
  .superRefine((p, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: "custom", path: ["eligibility"], message });
    // complete는 L4 검수로만 (policy-processing 3.3, D-38)
    if (p.eligibility.completeness === "complete") {
      if (p.review.status !== "done") issue("검수 완료 없이 complete");
      if (leaves([...p.eligibility.required, ...p.eligibility.exclusions]).some((c) => c.verificationLevel < 4)) {
        issue("L4 미만 조건이 있는 complete");
      }
    }
    const ids = leaves([...p.eligibility.required, ...p.eligibility.exclusions]).map((c) => c.id);
    if (new Set(ids).size !== ids.length) issue("조건 ID 중복");
  });
export type Policy = z.infer<typeof policySchema>;
export type PolicyInput = z.input<typeof policySchema>;
export type ConditionInput = z.input<typeof conditionSchema>;
