// 빠른 정책 찾기의 입력 상태. 화면 상태가 곧 표준 프로필이라 변환 과정에서 값이 달라지지 않는다.
import { GOALS } from "../domain/config.ts";
import { CATEGORIES, CATEGORY_LABEL } from "../domain/model/common.ts";
import type { profileSchema } from "../domain/model/profile.ts";
import { EDUCATION_OPTIONS, EMPLOYMENT_OPTIONS, INCOME_BANDS } from "../domain/options.ts";
import type { z } from "zod";

export type ProfileDraft = z.input<typeof profileSchema>;
export type RegionOption = { code: string; name: string; level: "sido" | "sigungu" | "district"; parent: string | null };
export type AnswerStatus = "unknown" | "skipped";

export const GOAL_LABEL: Record<(typeof GOALS)[number], string> = {
  get_job: "일자리 구하기", start_business: "창업하기", move_out: "독립·이사",
  save_money: "돈 모으기", build_skills: "역량 키우기", health_care: "건강 챙기기",
};
export const CATEGORY_SHORT: Record<(typeof CATEGORIES)[number], string> = {
  ...CATEGORY_LABEL, jobs: "일자리", finance: "금융", welfare: "복지·건강", culture: "문화",
};

type Choice = { value: string | number | boolean; label: string };
export type FieldSpec =
  | { type: "choice"; label: string; choices: readonly Choice[] }
  | { type: "multi"; label: string; choices: readonly Choice[] }
  | { type: "number"; label: string; unit: string; multiplier: number; min: number; max: number }
  | { type: "income"; label: string }
  | { type: "region"; label: string };

const yesNo = [{ value: true, label: "네" }, { value: false, label: "아니요" }] as const;
const num = (label: string, unit: string, min: number, max: number, multiplier = 1): FieldSpec =>
  ({ type: "number", label, unit, min, max, multiplier });

export const FIELDS = {
  age: num("만 나이", "세", 0, 120),
  residenceRegion: { type: "region", label: "거주 지역" },
  workplaceRegion: { type: "region", label: "근무 지역" },
  schoolRegion: { type: "region", label: "학교 소재지" },
  businessRegion: { type: "region", label: "사업장 소재지" },
  residenceMonths: num("거주 기간", "개월", 0, 1440),
  employmentStatus: { type: "choice", label: "취업 상태", choices: EMPLOYMENT_OPTIONS.employmentStatus.choices },
  workTypes: { type: "multi", label: "근로 형태", choices: EMPLOYMENT_OPTIONS.workTypes.choices },
  jobSeeking: { type: "choice", label: "구직 중", choices: yesNo },
  startupPreparing: { type: "choice", label: "창업 준비", choices: yesNo },
  highestEducation: { type: "choice", label: "마지막으로 마친 학교", choices: EDUCATION_OPTIONS.highestEducation.choices },
  enrollmentStatus: { type: "choice", label: "학적", choices: EDUCATION_OPTIONS.enrollmentStatus.choices },
  enrollmentLevel: { type: "choice", label: "다니는 학교", choices: EDUCATION_OPTIONS.enrollmentLevel.choices },
  personalIncome: { type: "income", label: "개인 월평균 소득(세전)" },
  householdIncome: { type: "income", label: "가구 월평균 소득(세전)" },
  householdSize: num("가구원 수", "명", 1, 20),
  healthInsuranceMonthly: num("월 건강보험료", "원", 0, 100_000_000),
  assets: num("내 자산", "만 원", 0, 100_000_000, 10_000),
  householdType: {
    type: "choice", label: "가구 형태",
    choices: [
      { value: "single", label: "혼자 살아요" }, { value: "with_parents", label: "부모님과" },
      { value: "couple", label: "배우자·연인과" }, { value: "with_children", label: "자녀와" }, { value: "other", label: "그 밖" },
    ],
  },
  maritalStatus: { type: "choice", label: "혼인 상태", choices: [{ value: "single", label: "미혼" }, { value: "married", label: "기혼" }] },
  housingType: {
    type: "choice", label: "주거 형태",
    choices: [
      { value: "monthly_rent", label: "월세" }, { value: "deposit_lease", label: "전세" }, { value: "owned", label: "자가" },
      { value: "family_home", label: "가족 집" }, { value: "dormitory", label: "기숙사" }, { value: "other", label: "그 밖" },
    ],
  },
  ownsNoHome: { type: "choice", label: "본인 명의 집 없음", choices: yesNo },
  "sensitive.disability": { type: "choice", label: "장애 등록", choices: yesNo },
  "sensitive.health": { type: "choice", label: "건강 관련 지원 대상", choices: yesNo },
  "sensitive.basic_livelihood": { type: "choice", label: "기초생활 수급", choices: yesNo },
  "sensitive.single_parent": { type: "choice", label: "한부모 가정", choices: yesNo },
} satisfies Record<string, FieldSpec>;
export type FieldName = keyof typeof FIELDS;

type AnyField = { status: string; value?: unknown; origin?: string };

export function getField(draft: ProfileDraft, name: FieldName): AnyField | undefined {
  const [head, key] = name.split(".");
  const source = (key ? (draft.sensitive ?? {}) : draft) as Record<string, AnyField | undefined>;
  return source[key ?? head!];
}

function put(draft: ProfileDraft, name: FieldName, field: AnyField | undefined): ProfileDraft {
  const [head, key] = name.split(".");
  const target: Record<string, unknown> = { ...(key ? (draft.sensitive ?? {}) : draft) };
  if (field) target[key ?? head!] = field;
  else delete target[key ?? head!];
  return (key ? { ...draft, sensitive: target } : target) as ProfileDraft;
}

/** 값이 undefined면 답을 지운다. 민감정보는 항상 직접 답변으로 기록한다. */
export function answer(
  draft: ProfileDraft, name: FieldName, value: unknown, origin: "form" | "answer" = "form",
): ProfileDraft {
  const empty = value === undefined || (Array.isArray(value) && value.length === 0);
  let next = put(
    draft, name,
    empty ? undefined : { status: "confirmed", origin: name.startsWith("sensitive.") ? "answer" : origin, value },
  );
  // 앞선 답에 딸린 값은 함께 지운다.
  if (name === "employmentStatus" && value !== "working") next = put(next, "workTypes", undefined);
  if (name === "enrollmentStatus" && value === "not_enrolled") next = put(next, "enrollmentLevel", undefined);
  return next;
}

export const mark = (draft: ProfileDraft, name: FieldName, status: AnswerStatus): ProfileDraft =>
  put(draft, name, { status });

export function parseNumber(spec: Extract<FieldSpec, { type: "number" }>, text: string): { value: number } | { error: string } {
  const t = text.trim();
  if (t === "") return { error: `${spec.label}: 값을 적어 주세요` };
  if (!/^\d+$/.test(t)) return { error: `${spec.label}: 숫자만 적어 주세요` };
  const n = Number(t);
  if (n < spec.min || n > spec.max) return { error: `${spec.label}: ${spec.min}~${spec.max} 사이로 적어 주세요` };
  return { value: n * spec.multiplier };
}

export function regionName(regions: RegionOption[], code: string): string {
  const names: string[] = [];
  for (let c: string | null = code; c; ) {
    const r: RegionOption | undefined = regions.find((x) => x.code === c);
    if (!r) break;
    names.unshift(r.name);
    c = r.parent;
  }
  return names.join(" ") || "알 수 없는 지역";
}

export function displayValue(name: FieldName, field: AnyField | undefined, regions: RegionOption[]): string {
  if (!field) return "건너뜀";
  if (field.status === "unknown") return "잘 모르겠어요";
  if (field.status === "skipped") return "응답하지 않음";
  const spec: FieldSpec = FIELDS[name];
  const v = field.value;
  const labelOf = (x: unknown) =>
    (spec.type === "choice" || spec.type === "multi") ? (spec.choices.find((c) => c.value === x)?.label ?? String(x)) : String(x);
  switch (spec.type) {
    case "choice": return labelOf(v);
    case "multi": return (v as unknown[]).map(labelOf).join(", ");
    case "number": return `${((v as number) / spec.multiplier).toLocaleString("ko-KR")}${spec.unit}`;
    case "region": return regionName(regions, v as string);
    case "income": {
      const r = v as { min: number; max: number | null };
      return INCOME_BANDS.find((b) => b.range.min === r.min && b.range.max === r.max)?.label ?? "직접 입력";
    }
  }
}

export const REQUIRED_FIELDS: FieldName[] = ["age", "residenceRegion", "employmentStatus"];

/** 확인 화면에 항상 보이는 항목과 수정할 단계 (UC-02-5) */
export const REVIEW_FIELDS: { name: FieldName; step: 1 | 2 | 3 }[] = [
  { name: "age", step: 1 }, { name: "residenceRegion", step: 1 },
  { name: "employmentStatus", step: 2 }, { name: "workTypes", step: 2 }, { name: "jobSeeking", step: 2 },
  { name: "startupPreparing", step: 2 }, { name: "enrollmentStatus", step: 2 }, { name: "enrollmentLevel", step: 2 },
  { name: "highestEducation", step: 2 }, { name: "housingType", step: 2 }, { name: "householdType", step: 2 },
  { name: "personalIncome", step: 3 }, { name: "householdIncome", step: 3 },
];
