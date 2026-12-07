// 사용자 화면에 보여줄 선택지 초안 (제안, D-48). 화면 구현은 Phase 3.
// 출처 코드와의 대응은 여기 두지 않는다 (src/ingestion/sources/<출처>/codeMap.ts).
import type { MoneyRange } from "./model/profile.ts";

/** 모든 선택 항목에 공통으로 붙는 답. 값이 아니라 상태가 된다. */
export const NON_ANSWERS = [
  { label: "잘 모르겠어요", status: "unknown" },
  { label: "응답하지 않을게요", status: "skipped" },
] as const;

export const EMPLOYMENT_OPTIONS = {
  employmentStatus: {
    question: "지금 일을 하고 있나요? (아르바이트 포함)",
    choices: [
      { value: "working", label: "일하고 있어요" },
      { value: "not_working", label: "일하고 있지 않아요" },
    ],
  },
  workTypes: {
    question: "어떤 형태로 일하나요? (여러 개 선택)",
    choices: [
      { value: "regular", label: "정규직" },
      { value: "fixed_term", label: "계약직·기간제" },
      { value: "part_time", label: "아르바이트·단시간" },
      { value: "daily", label: "일용직" },
      { value: "freelancer", label: "프리랜서" },
      { value: "self_employed", label: "내 사업을 해요" },
      { value: "farming", label: "농업·어업" },
    ],
  },
  jobSeeking: { question: "일자리를 찾고 있나요?", choices: [{ value: true, label: "네" }, { value: false, label: "아니요" }] },
  startupPreparing: { question: "창업을 준비하고 있나요?", choices: [{ value: true, label: "네" }, { value: false, label: "아니요" }] },
} as const;

export const EDUCATION_OPTIONS = {
  highestEducation: {
    question: "마지막으로 마친 학교는 어디인가요?",
    choices: [
      { value: "below_high_school", label: "고등학교를 마치지 않았어요" },
      { value: "high_school", label: "고등학교 졸업" },
      { value: "associate", label: "전문대 졸업" },
      { value: "bachelor", label: "대학교 졸업" },
      { value: "graduate_degree", label: "대학원 졸업" },
    ],
  },
  enrollmentStatus: {
    question: "지금 학교에 다니고 있나요?",
    choices: [
      { value: "enrolled", label: "재학 중" },
      { value: "on_leave", label: "휴학 중" },
      { value: "expected_graduation", label: "졸업을 앞두고 있어요" },
      { value: "not_enrolled", label: "다니지 않아요" },
    ],
  },
  enrollmentLevel: {
    question: "어느 학교에 다니나요?",
    choices: [
      { value: "high_school", label: "고등학교" },
      { value: "university", label: "대학·전문대" },
      { value: "graduate_school", label: "대학원" },
    ],
  },
} as const;

const M = 10_000;
/** 월평균 세전 소득 구간 (D-50). min 이상 max 미만. 개인·가구에 같은 구간을 쓰되 질문을 분리한다. */
export const INCOME_BANDS: { id: string; label: string; range: MoneyRange }[] = [
  { id: "none", label: "소득 없음", range: { min: 0, max: 0, period: "monthly" } },
  { id: "under_100", label: "100만 원 미만", range: { min: 1, max: 100 * M, period: "monthly" } },
  { id: "100_200", label: "100만 원 이상 ~ 200만 원 미만", range: { min: 100 * M, max: 200 * M, period: "monthly" } },
  { id: "200_300", label: "200만 원 이상 ~ 300만 원 미만", range: { min: 200 * M, max: 300 * M, period: "monthly" } },
  { id: "300_400", label: "300만 원 이상 ~ 400만 원 미만", range: { min: 300 * M, max: 400 * M, period: "monthly" } },
  { id: "400_500", label: "400만 원 이상 ~ 500만 원 미만", range: { min: 400 * M, max: 500 * M, period: "monthly" } },
  { id: "over_500", label: "500만 원 이상", range: { min: 500 * M, max: null, period: "monthly" } },
];

export const INCOME_QUESTIONS = {
  personalIncome: "나 혼자의 월평균 소득(세금 떼기 전)은 어느 정도인가요?",
  householdIncome: "함께 사는 가족 모두의 월평균 소득(세금 떼기 전)은 어느 정도인가요?",
} as const;
