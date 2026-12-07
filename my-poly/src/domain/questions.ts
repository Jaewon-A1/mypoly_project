// 추가 질문 대상 선정과 고정 문구 (matching 5.1, D-52). 외부 AI를 부르지 않는다.
import type { Profile } from "./model/profile.ts";
import type { Evaluation } from "./ranking.ts";

export const QUESTIONS_PER_ROUND = 2;
export const MAX_ROUNDS = 3;

const FIELD_TEXT: Record<string, { label: string; text: string }> = {
  age: { label: "나이", text: "만 나이가 어떻게 되세요?" },
  residenceRegion: { label: "거주 지역", text: "지금 어디에 살고 있어요?" },
  employmentStatus: { label: "취업 상태", text: "지금 일을 하고 있나요? (아르바이트 포함)" },
  workTypes: { label: "근로 형태", text: "어떤 형태로 일하나요?" },
  jobSeeking: { label: "구직 여부", text: "일자리를 찾고 있나요?" },
  startupPreparing: { label: "창업 준비", text: "창업을 준비하고 있나요?" },
  highestEducation: { label: "학력", text: "마지막으로 마친 학교는 어디인가요?" },
  enrollmentStatus: { label: "학적", text: "지금 학교에 다니고 있나요?" },
  enrollmentLevel: { label: "학교", text: "어느 학교에 다니나요?" },
  householdSize: { label: "가구원 수", text: "함께 사는 가족은 나를 포함해 몇 명이에요?" },
  householdIncome: { label: "가구 소득", text: "함께 사는 가족 모두의 월평균 소득(세금 떼기 전)은 어느 정도인가요?" },
  personalIncome: { label: "개인 소득", text: "나 혼자의 월평균 소득(세금 떼기 전)은 어느 정도인가요?" },
  healthInsuranceMonthly: { label: "건강보험료", text: "한 달에 내는 건강보험료는 얼마인가요?" },
  assets: { label: "자산", text: "내 이름의 자산은 모두 얼마쯤인가요?" },
  residenceMonths: { label: "거주 기간", text: "지금 사는 곳에 산 지 몇 개월 됐어요?" },
  workplaceRegion: { label: "근무 지역", text: "일하는 곳은 어느 지역인가요?" },
  schoolRegion: { label: "학교 소재지", text: "다니는 학교는 어느 지역에 있나요?" },
  businessRegion: { label: "사업장 소재지", text: "사업장은 어느 지역에 있나요?" },
  householdType: { label: "가구 형태", text: "누구와 함께 살고 있어요?" },
  maritalStatus: { label: "혼인 상태", text: "혼인 상태를 알려 주시겠어요?" },
  housingType: { label: "주거 형태", text: "지금 어떤 집에 살고 있어요?" },
  ownsNoHome: { label: "주택 소유", text: "본인 이름의 집이 없나요?" },
  "sensitive.disability": { label: "장애 여부", text: "장애 등록이 되어 있나요?" },
  "sensitive.health": { label: "건강 상태", text: "건강 관련 지원 대상에 해당하나요?" },
  "sensitive.basic_livelihood": { label: "수급 여부", text: "기초생활 수급 대상인가요?" },
  "sensitive.single_parent": { label: "한부모 여부", text: "한부모 가정에 해당하나요?" },
};

const FIRST_FIELDS = ["age", "residenceRegion", "employmentStatus"];

function fieldState(profile: Profile, name: string): string | undefined {
  const [head, key] = name.split(".");
  const source = (key ? profile.sensitive : profile) as unknown as Record<string, { status?: string } | undefined>;
  return source[key ?? head!]?.status;
}

/**
 * 답에 따라 판정이 바뀔 수 있는 항목을 우선순위 순으로 돌려준다.
 * 이미 답했거나(잘 모름 포함) 건너뛴 항목, 확인 전 추출값이 아닌 값은 다시 묻지 않는다.
 */
export function fieldsToCheck(profile: Profile, all: Evaluation[]): string[] {
  const score = new Map<string, number>();
  const count = new Map<string, number>();
  for (const e of all) {
    // 미충족이 이미 있거나 추천하지 않는 정책만을 위해서는 묻지 않는다.
    if (e.verdict !== "needs_check" || e.excludedReason) continue;
    const weight = e.fit.highRelevance ? 100 : 1;
    for (const f of new Set(e.conditions.flatMap((c) => (c.state === "needs_check" ? c.missingFields : [])))) {
      score.set(f, (score.get(f) ?? 0) + weight);
      count.set(f, (count.get(f) ?? 0) + 1);
    }
  }
  const rank = (f: string) => (FIRST_FIELDS.includes(f) ? FIRST_FIELDS.indexOf(f) : FIRST_FIELDS.length);
  return [...score.keys()]
    .filter((f) => [undefined, "conflict", "unconfirmed"].includes(fieldState(profile, f)))
    .sort((a, b) => rank(a) - rank(b) || score.get(b)! - score.get(a)! || a.localeCompare(b));
}

export type Question = { field: string; label: string; text: string; why: string; sensitive: boolean };

export function nextQuestions(profile: Profile, all: Evaluation[]): Question[] {
  const fields = fieldsToCheck(profile, all).filter((f) => f in FIELD_TEXT);
  // 민감정보는 다른 질문이 없을 때 하나씩만 묻는다.
  const ordinary = fields.filter((f) => !f.startsWith("sensitive."));
  const chosen = ordinary.length ? ordinary.slice(0, QUESTIONS_PER_ROUND) : fields.slice(0, 1);
  return chosen.map((field) => {
    const n = all.filter(
      (e) => e.verdict === "needs_check" && !e.excludedReason && e.conditions.some((c) => c.missingFields.includes(field)),
    ).length;
    const sensitive = field.startsWith("sensitive.");
    const why = `정책 ${n}건의 대상인지 확인할 때 필요해요.`;
    return {
      field,
      ...FIELD_TEXT[field]!,
      why: sensitive ? `${why} 이 답은 조건 비교에만 쓰고 저장하지 않아요. 답하지 않아도 돼요.` : why,
      sensitive,
    };
  });
}
