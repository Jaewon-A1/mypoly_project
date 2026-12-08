// 전체 검수 체크리스트 (policy-processing 7.2.1). 모두 확인해야 완료할 수 있다.
export const CHECKLIST = {
  notice: "공식 공고(운영기관)를 확인했고 링크가 유효함",
  period: "신청 기간, 연장·조기 마감 문구",
  age: "연령 (기준일, 병역 연장)",
  region: "지역: 거주·근무·학교·사업장 중 무엇인지",
  income: "소득·자산 (단위, 기준 연도)",
  status: "취업·학력·가구·주거",
  exclusion: "제외·중복 수혜 제한",
  structure: "AND/OR/예외 구조",
  missing: "빠진 조건이 있는지 (있으면 추가함)",
  apply: "신청 방법·서류·문의처",
} as const;
export type ChecklistKey = keyof typeof CHECKLIST;
