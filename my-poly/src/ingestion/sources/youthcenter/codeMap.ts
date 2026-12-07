// 온통청년 코드명 → MyPoly 표준 값 대응 (제안, 사용자 승인 전).
// approved가 false인 동안에는 변환한 조건을 assumed로 두어 자격 판정에 쓰지 않는다.
import type { ConditionValue } from "../../../domain/model/policy.ts";

export const CODE_MAP_APPROVED: boolean = false;

export const EMPLOYMENT_MAP: Record<string, ConditionValue<"employment">> = {
  "재직자": { employmentStatus: ["working"] },
  "자영업자": { workTypes: ["self_employed"] },
  "미취업자": { employmentStatus: ["not_working"] },
  "프리랜서": { workTypes: ["freelancer"] },
  "일용근로자": { workTypes: ["daily"] },
  "(예비)창업자": { startupPreparing: true },
  "단기근로자": { workTypes: ["part_time"] },
  "영농종사자": { workTypes: ["farming"] },
};

export const EDUCATION_MAP: Record<string, ConditionValue<"education">> = {
  "고졸 미만": { highestEducation: ["below_high_school"] },
  "고교 재학": { enrollmentStatus: ["enrolled"], enrollmentLevel: ["high_school"] },
  "고졸 예정": { enrollmentStatus: ["expected_graduation"], enrollmentLevel: ["high_school"] },
  "고교 졸업": { highestEducation: ["high_school"] },
  "대학 재학": { enrollmentStatus: ["enrolled", "on_leave"], enrollmentLevel: ["university"] },
  "대졸 예정": { enrollmentStatus: ["expected_graduation"], enrollmentLevel: ["university"] },
  "대학 졸업": { highestEducation: ["associate", "bachelor"] },
  "석·박사": { highestEducation: ["graduate_degree"] },
};

export const MARITAL_MAP: Record<string, ConditionValue<"household">> = {
  "기혼": { maritalStatus: ["married"] },
  "미혼": { maritalStatus: ["single"] },
};
