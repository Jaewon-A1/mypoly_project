// 사용자 상황 프로필. 이용 중에만 존재하며 저장하지 않는다 (data-schema 9).
import { z } from "zod";
import { GOALS } from "../config.ts";
import {
  categorySchema, EMPLOYMENT_STATUS, ENROLLMENT_LEVEL, ENROLLMENT_STATUS, HIGHEST_EDUCATION,
  HOUSEHOLD_TYPES, HOUSING_TYPES, MARITAL_STATUS, SENSITIVE_KEYS, WORK_TYPES,
} from "./common.ts";

/**
 * confirmed: 판정에 쓸 수 있음 / unconfirmed: 확인 전 추출값 / conflict: 값이 서로 다름
 * unknown: 미확인("잘 모르겠어요" 포함) / skipped: 응답하지 않음 / not_applicable: 해당 없음
 * "제한 없음"은 정책 쪽 상태이고, "소득 없음"은 0원이라는 확인된 값이다.
 */
export const FIELD_STATUS = ["confirmed", "unconfirmed", "conflict", "unknown", "skipped", "not_applicable"] as const;
const HAS_VALUE = new Set(["confirmed", "unconfirmed"]);

function field<T extends z.ZodType>(value: T) {
  return z
    .strictObject({
      status: z.enum(FIELD_STATUS),
      value: value.optional(),
      origin: z.enum(["form", "text", "answer", "edit"]).optional(),
      precision: z.enum(["exact", "approx", "range"]).optional(),
    })
    .superRefine((f, ctx) => {
      const has = f.value !== undefined;
      if (HAS_VALUE.has(f.status) && !has) ctx.addIssue({ code: "custom", path: ["value"], message: "값이 필요함" });
      if (!HAS_VALUE.has(f.status) && has) ctx.addIssue({ code: "custom", path: ["value"], message: "값을 둘 수 없음" });
      // 서술에서 추출한 값은 사용자가 확인하기 전까지 확정이 아니다.
      if (f.status === "confirmed" && f.origin === "text") {
        ctx.addIssue({ code: "custom", path: ["origin"], message: "확인 전 추출값은 confirmed가 될 수 없음" });
      }
    });
}
export type Field<T> = {
  status: (typeof FIELD_STATUS)[number];
  value?: T | undefined;
  origin?: "form" | "text" | "answer" | "edit" | undefined;
  precision?: "exact" | "approx" | "range" | undefined;
};

/** 원 단위. min 이상 max 미만. max null은 상한 없음. min=max=0은 "소득 없음". */
export const moneyRangeSchema = z
  .strictObject({
    min: z.number().int().nonnegative(),
    max: z.number().int().nonnegative().nullable(),
    period: z.enum(["monthly", "annual"]),
  })
  .refine((r) => r.max === null || r.max > r.min || (r.min === 0 && r.max === 0), "범위 오류");
export type MoneyRange = z.infer<typeof moneyRangeSchema>;

const regionCode = z.string().min(1).max(40);

export const profileSchema = z.strictObject({
  age: field(z.number().int().min(0).max(120)).optional(),
  residenceRegion: field(regionCode).optional(),
  workplaceRegion: field(regionCode).optional(),
  schoolRegion: field(regionCode).optional(),
  businessRegion: field(regionCode).optional(),
  residenceMonths: field(z.number().int().min(0).max(1440)).optional(),

  // 취업 상태, 근로 형태, 구직 여부는 서로 독립이다. 재학 중 아르바이트하며 구직할 수 있다.
  employmentStatus: field(z.enum(EMPLOYMENT_STATUS)).optional(),
  workTypes: field(z.array(z.enum(WORK_TYPES)).min(1).max(WORK_TYPES.length)).optional(),
  jobSeeking: field(z.boolean()).optional(),
  startupPreparing: field(z.boolean()).optional(),

  highestEducation: field(z.enum(HIGHEST_EDUCATION)).optional(),
  enrollmentStatus: field(z.enum(ENROLLMENT_STATUS)).optional(),
  enrollmentLevel: field(z.enum(ENROLLMENT_LEVEL)).optional(),

  personalIncome: field(moneyRangeSchema).optional(),
  householdIncome: field(moneyRangeSchema).optional(),
  householdSize: field(z.number().int().min(1).max(20)).optional(),
  healthInsuranceMonthly: field(z.number().int().nonnegative()).optional(),
  assets: field(z.number().int().nonnegative()).optional(),

  householdType: field(z.enum(HOUSEHOLD_TYPES)).optional(),
  maritalStatus: field(z.enum(MARITAL_STATUS)).optional(),
  housingType: field(z.enum(HOUSING_TYPES)).optional(),
  ownsNoHome: field(z.boolean()).optional(),

  interests: z.array(categorySchema).max(8).default([]),
  goals: z.array(z.enum(GOALS)).max(GOALS.length).default([]),
  inferredNeeds: z.array(categorySchema).max(8).default([]),
  plannedChanges: z.array(z.enum(["resign", "graduate", "move_out", "start_business"])).max(4).default([]),

  /** 민감정보는 사용자가 목적을 안내받고 직접 답한 값만 받는다. */
  sensitive: z
    .partialRecord(
      z.enum(SENSITIVE_KEYS),
      field(z.boolean()).refine((f) => f.status !== "confirmed" || f.origin === "answer", "직접 답변만 허용"),
    )
    .default({}),
});

export type Profile = z.infer<typeof profileSchema>;

/** 판정에 쓸 수 있는 값만 돌려준다. */
export function confirmed<T>(f: Field<T> | undefined): T | undefined {
  return f?.status === "confirmed" ? f.value : undefined;
}
