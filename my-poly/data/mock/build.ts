// 가상 정책을 만드는 도우미. 모든 값은 지어낸 것이며 실제 정책을 옮기지 않는다.
import type { ConditionInput, PolicyInput } from "../../src/domain/model/policy.ts";
import type { ConditionKind } from "../../src/domain/model/policy.ts";

type Extra = Partial<Omit<ConditionInput, "id" | "kind" | "value">>;

/** 기본은 L4 검수 조건 */
export function cond(id: string, kind: ConditionKind, value: object, extra: Extra = {}): ConditionInput {
  const quote = extra.originalText ?? `[가상] ${id} 조건 원문`;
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

export function policy(id: string, title: string, spec: PolicySpec = {}, sourceId = "MOCK-A"): PolicyInput {
  const { required = [], exclusions = [], completeness = "complete", ...rest } = spec;
  return {
    id,
    isMock: true,
    title: `[가상] ${title}`,
    summary: "[가상] 개발과 시연을 위한 지어낸 정책입니다.",
    benefitText: "[가상] 지원 내용",
    categoryPrimary: "jobs",
    apply: { periodType: "fixed", start: "2026-01-01", end: "2027-12-31" },
    operatorName: "[가상] 청년지원기관",
    sourceUrl: `https://example.invalid/mock/${id}`,
    sourceRefs: [{ sourceId, externalId: id }],
    programYear: 2026,
    round: 1,
    collectedAt: "2026-12-01",
    verifiedAt: "2026-12-01",
    eligibility: { completeness, required, exclusions },
    review:
      completeness === "complete"
        ? { status: "done", reviewedAt: "2026-12-01", reviewerRoleId: "mock-reviewer" }
        : { status: "not_reviewed" },
    ...rest,
  };
}
