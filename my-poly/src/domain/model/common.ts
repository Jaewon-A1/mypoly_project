// MyPoly 표준 데이터의 공통 값 (specs/canonical-model.md). 어떤 출처의 코드에도 맞추지 않는다.
import { z } from "zod";

export const CATEGORIES = ["jobs", "startup", "housing", "finance", "education", "welfare", "culture", "etc"] as const;
export const categorySchema = z.enum(CATEGORIES);
export type Category = z.infer<typeof categorySchema>;

export const CATEGORY_LABEL: Record<Category, string> = {
  jobs: "일자리 및 취업", startup: "창업", housing: "주거", finance: "금융 및 자산 형성",
  education: "교육", welfare: "복지 및 건강", culture: "문화 및 생활", etc: "기타",
};

export const EMPLOYMENT_STATUS = ["working", "not_working"] as const;
export const WORK_TYPES = ["regular", "fixed_term", "part_time", "daily", "freelancer", "self_employed", "farming"] as const;
export const HIGHEST_EDUCATION = ["below_high_school", "high_school", "associate", "bachelor", "graduate_degree"] as const;
export const ENROLLMENT_STATUS = ["enrolled", "on_leave", "expected_graduation", "not_enrolled"] as const;
export const ENROLLMENT_LEVEL = ["high_school", "university", "graduate_school"] as const;
export const HOUSEHOLD_TYPES = ["single", "with_parents", "couple", "with_children", "other"] as const;
export const MARITAL_STATUS = ["single", "married"] as const;
export const HOUSING_TYPES = ["monthly_rent", "deposit_lease", "owned", "family_home", "dormitory", "other"] as const;
export const SENSITIVE_KEYS = ["disability", "health", "basic_livelihood", "single_parent"] as const;
export type SensitiveKey = (typeof SENSITIVE_KEYS)[number];
export const REGION_BASIS = ["residence", "workplace", "school", "business"] as const;
export type RegionBasis = (typeof REGION_BASIS)[number];

/** YYYY-MM-DD이며 실제로 존재하는 날짜 */
export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => {
  const t = Date.parse(`${v}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(v);
}, "존재하지 않는 날짜");

export const httpUrlSchema = z.url({ protocol: /^https?$/ });
