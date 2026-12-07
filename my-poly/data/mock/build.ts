// 가상 정책을 만드는 도우미. 모든 값은 지어낸 것이며 실제 정책을 옮기지 않는다.
import type { ConditionInput, PolicyInput } from "../../src/domain/model/policy.ts";
import type { ConditionKind } from "../../src/domain/model/policy.ts";
import { MOCK_REGIONS } from "./regions.ts";

type Extra = Partial<Omit<ConditionInput, "id" | "kind" | "value">>;

const WORDS: Record<string, string> = {
  not_working: "일하지 않는 사람", working: "일하는 사람", regular: "정규직", fixed_term: "계약직", freelancer: "프리랜서",
  enrolled: "재학", on_leave: "휴학", university: "대학", bachelor: "대졸", graduate_degree: "대학원 졸업",
  monthly_rent: "월세", disability: "장애인", residence: "거주", workplace: "근무", school: "재학", business: "사업장",
};
const words = (list: string[] = []) => list.map((v) => WORDS[v] ?? v).join("·");
const won = (v: number) => `${(v / 10_000).toLocaleString("ko-KR")}만 원`;

type Described = {
  min?: number; max?: number; year?: number; scope?: string; basis?: string; method?: string; period?: string;
  regionCodes?: string[]; employmentStatus?: string[]; workTypes?: string[]; startupPreparing?: boolean;
  enrollmentStatus?: string[]; enrollmentLevel?: string[]; highestEducation?: string[]; types?: string[]; sensitiveKey?: string;
};

/** 화면에 보일 가상 공고 문장 */
function describe(kind: ConditionKind, v: Described): string {
  const regionName = (c: string) => MOCK_REGIONS.find((r) => r.code === c)?.name ?? "알 수 없는 지역";
  switch (kind) {
    case "age":
      return `만 ${[v.min !== undefined && `${v.min}세 이상`, v.max !== undefined && `${v.max}세 이하`].filter(Boolean).join(" ")}`;
    case "region":
      if (v.scope !== "restricted") return v.scope === "nationwide" ? "전국 누구나" : "지역 요건은 공고 참조";
      return `${(v.regionCodes ?? []).map(regionName).join(", ")} ${WORDS[v.basis ?? ""] ?? ""}`;
    case "employment":
      return [v.employmentStatus && words(v.employmentStatus), v.workTypes && `${words(v.workTypes)} 근로`,
        v.startupPreparing && "창업 준비 중"].filter(Boolean).join(", ");
    case "education":
      return `${words(v.enrollmentLevel)} ${words(v.enrollmentStatus)}${words(v.highestEducation)}`.trim();
    case "income": {
      const who = v.basis === "personal" ? "개인" : "가구";
      if (v.method === "median_ratio") return `${who} 소득이 ${v.year}년 기준 중위소득 ${v.max}% 이하`;
      if (v.method === "health_premium") return `월 건강보험료 ${won(v.max ?? 0)} 이하`;
      return `${who} ${v.period === "annual" ? "연소득" : "월평균 소득"} ${won(v.max ?? 0)} 이하`;
    }
    case "asset": return `자산 ${won(v.max ?? 0)} 이하`;
    case "housing": return `무주택 ${words(v.types)} 거주`;
    case "other": return `${words([v.sensitiveKey ?? ""])} 대상`;
    default: return "자격 요건";
  }
}

/** 기본은 L4 검수 조건 */
export function cond(id: string, kind: ConditionKind, value: object, extra: Extra = {}): ConditionInput {
  const quote = extra.originalText ?? `[가상] ${describe(kind, value as Described)}`;
  return {
    id, kind, value: value as never, constraintState: "specified", originalText: quote,
    structuredBy: "manual", verificationLevel: 4,
    evidence: [{ sourceId: "MOCK-A", sourceField: id, quote, sourceHash: `h-${id}` }],
    ...extra,
  } as ConditionInput;
}

export const age = (id: string, min?: number, max?: number, extra: Extra = {}, more: object = {}) =>
  cond(id, "age", { ...(min !== undefined && { min }), ...(max !== undefined && { max }), ...more }, extra);
export const lives = (id: string, regionCodes: string[], extra: Extra = {}, basis = "residence") =>
  cond(id, "region", { basis, scope: "restricted", regionCodes }, extra);
export const nationwide = (id: string, extra: Extra = {}) =>
  cond(id, "region", { basis: "residence", scope: "nationwide" }, extra);
export const notWorking = (id: string, extra: Extra = {}) =>
  cond(id, "employment", { employmentStatus: ["not_working"] }, extra);
export const textOnly = (id: string, text: string, kind: ConditionKind = "other"): ConditionInput =>
  ({
    id, kind, constraintState: "text_only", originalText: text, structuredBy: "source", verificationLevel: 1,
  }) as ConditionInput;

export type PolicySpec = Partial<Omit<PolicyInput, "id" | "eligibility" | "title">> & {
  required?: PolicyInput["eligibility"]["required"];
  exclusions?: PolicyInput["eligibility"]["exclusions"];
  completeness?: "complete" | "partial" | "unknown";
};

/** 화면 확인용 가상 혜택 문구. 실제 금액이 아니다. */
const BENEFITS: Record<string, string> = {
  M01: "[가상] 월 30만 원, 최대 3개월", M02: "[가상] 월 20만 원, 최대 6개월", M03: "[가상] 연 10만 원 이용권",
  M08: "[가상] 월 20만 원, 최대 12개월", M09: "[가상] 1회 3일 무료 대여", M10: "[가상] 저축액만큼 추가 적립",
  M11: "[가상] 교통비 월 3만 원", M12: "[가상] 학자금 대출 이자 지원", M13: "[가상] 의료비 연 50만 원 한도",
  M14: "[가상] 보증금 대출 이자 지원", M24: "[가상] 1:1 진로 상담", M25: "[가상] 응시료 연 2회 지원",
  M26: "[가상] 이력서 첨삭 1회", M33: "[가상] 취업 준비 비용 50만 원",
};

/** 원문 근거의 출처는 그 정책 기록의 출처와 같아야 한다. 권한 철회·삭제가 출처 단위라서다. */
function attribute<T>(nodes: T, sourceId: string): T {
  return JSON.parse(JSON.stringify(nodes), (key, value) => (key === "sourceId" ? sourceId : value)) as T;
}

export function policy(id: string, title: string, spec: PolicySpec = {}, sourceId = "MOCK-A"): PolicyInput {
  const { required = [], exclusions = [], completeness = "complete", ...rest } = spec;
  return {
    id,
    isMock: true,
    title: `[가상] ${title}`,
    summary: "[가상] 개발과 시연을 위한 지어낸 정책입니다.",
    benefitText: BENEFITS[id] ?? "[가상] 상담과 프로그램 참여 지원",
    categoryPrimary: "jobs",
    apply: { periodType: "fixed", start: "2026-01-01", end: "2027-12-31" },
    operatorName: "[가상] 청년지원기관",
    sourceUrl: `https://example.invalid/mock/${id}`,
    sourceRefs: [{ sourceId, externalId: id }],
    programYear: 2026,
    round: 1,
    collectedAt: "2026-12-01",
    verifiedAt: "2026-12-01",
    eligibility: { completeness, required: attribute(required, sourceId), exclusions: attribute(exclusions, sourceId) },
    review:
      completeness === "complete"
        ? { status: "done", reviewedAt: "2026-12-01", reviewerRoleId: "mock-reviewer" }
        : { status: "not_reviewed" },
    ...rest,
  };
}
