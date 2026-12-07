// 규칙 기반 추천 근거 (matching 5.2·6절). 판정 결과에 있는 사실만 문장으로 옮긴다.
import type { ConditionResult, Eligibility, ReasonCode } from "./eligibility.ts";
import type { Fit } from "./fit.ts";
import { CATEGORY_LABEL } from "./model/common.ts";
import type { Policy } from "./model/policy.ts";
import type { Profile } from "./model/profile.ts";
import type { Recruit } from "./recruit.ts";
import type { Group } from "./ranking.ts";

export type Reasons = {
  /** 확인된 조건 */
  confirmed: string[];
  /** 추가 확인이 필요한 조건 */
  toCheck: string[];
  notMet: string[];
  /** 사용자 상황과의 연결. 자격 근거와 나눠 보여준다. */
  connection: string[];
  guidance: string[];
};

export const FINAL_NOTICE = "최종 신청 자격은 해당 정책의 공식 운영기관에서 판단해요.";

const CHECK_TEXT: Partial<Record<ReasonCode, (label: string) => string>> = {
  missing_input: (l) => `${l} 정보를 알려 주시면 확인할 수 있어요`,
  imprecise_input: (l) => `${l} 구간이 기준에 걸쳐 있어 정확한 금액 확인이 필요해요`,
  period_mismatch: (l) => `${l} 기준 기간(월·연)이 달라 확인이 필요해요`,
  basis_mismatch: (l) => `${l} 산정 기준(세후·소득인정액 등)이 달라 확인이 필요해요`,
  no_reference_data: (l) => `${l} 기준값이 없어 공식 공고 확인이 필요해요`,
  unverified: (l) => `${l} 조건은 아직 검수 전이라 공식 공고 확인이 필요해요`,
  conflict: (l) => `${l} 조건의 출처 정보가 서로 달라 확인이 필요해요`,
  text_only: (l) => `${l} 조건은 공고 원문을 읽고 확인해 주세요`,
  no_data: (l) => `${l} 조건 정보가 확인되지 않았어요`,
  boundary_basis: (l) => `${l} 계산 기준일에 따라 달라질 수 있어요`,
  extension_possible: (l) => `${l} 상한 연장 대상인지 확인해 주세요`,
  upper_region_only: (l) => `${l}: 시·군·구까지 확인해야 해요`,
  residence_period: (l) => `${l}의 최소 거주 기간을 확인해야 해요`,
};

const unique = (list: string[]) => [...new Set(list)];

function notMetText(c: ConditionResult): string {
  if (c.changeable && c.minAge !== undefined) return `만 ${c.minAge}세부터 신청할 수 있어요`;
  if (c.changeable) return `${c.label} 조건은 상황이 바뀌면 다시 확인할 수 있어요`;
  return c.role === "exclusion" ? `${c.label}에 해당해요` : `${c.label} 조건이 맞지 않아요`;
}

export function buildReasons(input: {
  policy: Policy; profile: Profile; eligibility: Eligibility; fit: Fit; recruit: Recruit; group: Group;
}): Reasons {
  const { policy, profile, eligibility, fit, recruit, group } = input;
  const { conditions, verdict } = eligibility;

  const confirmedList = conditions
    .filter((c) => c.state === "met" || c.state === "none")
    .map((c) => {
      if (c.state === "none") return `${c.label}: 제한이 없어요`;
      return c.role === "exclusion" ? `${c.label}에 해당하지 않아요` : `${c.label} 조건을 충족해요`;
    });
  // 조건 충족 판정에서 남는 확인 필요·미충족 항목은 OR 묶음의 다른 선택지이므로 나열하지 않는다.
  const toCheck = verdict === "eligible"
    ? []
    : conditions.filter((c) => c.state === "needs_check").map((c) => CHECK_TEXT[c.reason]?.(c.label) ?? `${c.label} 확인이 필요해요`);
  if (verdict !== "ineligible" && eligibility.completeness !== "complete") {
    toCheck.push("공고의 전체 조건이 아직 검수되지 않았어요");
  }
  if (verdict !== "ineligible" && policy.anomaly !== "none") {
    toCheck.push("출처 정보가 서로 다르거나 오래되어 공식 공고 확인이 필요해요");
  }
  const notMet = verdict === "ineligible"
    ? conditions.filter((c) => c.state === "unmet" && !c.alternative).map(notMetText)
    : [];

  const connection: string[] = [];
  if (fit.parts.situation === 30) connection.push("지금 상황을 대상으로 하는 정책이에요");
  else if (fit.parts.situation) connection.push("지금 상황에 도움이 될 수 있어요");
  if (fit.parts.interest === 30) connection.push(`관심 분야 '${CATEGORY_LABEL[policy.categoryPrimary]}' 정책이에요`);
  else if (fit.parts.interest) connection.push("관심 분야와 관련 있는 정책이에요");
  if (fit.parts.goal) connection.push("말씀하신 목표와 연결돼요");
  if (profile.inferredNeeds.includes(policy.categoryPrimary)) {
    connection.push("이런 도움이 필요할 수 있어 함께 보여드려요 (추정)");
  }

  const guidance: string[] = [];
  if (recruit.status === "upcoming" && recruit.start) guidance.push(`${recruit.start}부터 신청할 수 있어요`);
  if (recruit.status === "unknown") guidance.push("모집 여부를 공식 안내에서 확인해 주세요");
  if (recruit.notices.includes("may_close_early")) guidance.push("조기 마감될 수 있어요");
  if (group === "D" && verdict === "ineligible" && recruit.status !== "upcoming" && recruit.status !== "always") {
    guidance.push("다음 모집 일정은 확인되지 않았어요");
  }
  if (group === "other_region") guidance.push("거주 요건을 공식 공고에서 확인해 주세요");
  if (conditions.some((c) => c.notes.includes("legacy_region_check_original"))) {
    guidance.push("행정구역 개편 전 기준이라 공고 원문을 확인해 주세요");
  }

  if (conditions.some((c) => c.notes.includes("mock_reference_table"))) {
    guidance.push("실제 고시가 아닌 가상 기준 중위소득 표로 비교한 체험 결과예요");
  }

  return {
    confirmed: unique(confirmedList), toCheck: unique(toCheck), notMet: unique(notMet),
    connection: unique(connection), guidance: unique(guidance),
  };
}
