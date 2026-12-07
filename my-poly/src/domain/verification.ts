// 검증 수준 L0~L4와 원문 근거 (policy-processing 3·5절).
import { type Condition, type Policy, leaves } from "./model/policy.ts";

/** 충족·미충족 판정의 근거로 쓸 수 있는 조건인가 (3.2절). L2·L3는 쓰지 않는다 (D-38). */
export function usableForVerdict(c: Condition): boolean {
  if (c.assumed || c.anomaly !== "none") return false;
  if (c.constraintState !== "specified" && c.constraintState !== "none") return false;
  return c.verificationLevel === 4 || (c.verificationLevel === 1 && c.meaningConfirmed);
}

const judged = (p: Policy) => leaves([...p.eligibility.required, ...p.eligibility.exclusions]);

/** 정책 수준은 필수·제외 조건의 최솟값. 조건이 없으면 검수 완료만 L4로 본다. */
export function policyLevel(p: Policy): number {
  const list = judged(p);
  if (list.length === 0) return p.review.status === "done" ? 4 : 1;
  return Math.min(...list.map((c) => c.verificationLevel));
}

/** AC-16-2: 근거 인용문이 해당 원문 필드에 그대로 있는지 확인한다. */
export function hasValidEvidence(c: Condition, sourceTexts: Record<string, string>): boolean {
  return c.evidence.every((e) => sourceTexts[e.sourceField]?.includes(e.quote) ?? false);
}

/**
 * 원문 해시가 바뀐 조건의 검증을 해제한다 (AC-16-4, T-63).
 * currentHashes의 키는 "sourceId:sourceField"이며, 키가 없으면 바뀌지 않은 것으로 본다.
 */
export function applySourceChange(p: Policy, currentHashes: Record<string, string>): Policy {
  let changed = false;
  const demote = (n: Policy["eligibility"]["required"][number]): Policy["eligibility"]["required"][number] => {
    if ("allOf" in n) return { allOf: n.allOf.map(demote) };
    if ("anyOf" in n) return { anyOf: n.anyOf.map(demote) };
    const stale = n.evidence.some((e) => {
      const now = currentHashes[`${e.sourceId}:${e.sourceField}`];
      return now !== undefined && now !== e.sourceHash;
    });
    if (!stale) return n;
    changed = true;
    return { ...n, verificationLevel: 1, meaningConfirmed: false };
  };
  const required = p.eligibility.required.map(demote);
  const exclusions = p.eligibility.exclusions.map(demote);
  if (!changed) return p;
  return {
    ...p,
    eligibility: { ...p.eligibility, required, exclusions, completeness: "partial" },
    review: { ...p.review, status: "needs_rereview", reason: "원문 변경" },
  };
}

/** 검수 기록이 없는 complete는 인정하지 않는다 (스키마를 거치지 않은 값에 대한 방어). */
export function effectiveCompleteness(p: Policy): Policy["eligibility"]["completeness"] {
  const complete =
    p.eligibility.completeness === "complete" &&
    p.review.status === "done" &&
    judged(p).every((c) => c.verificationLevel === 4);
  return complete ? "complete" : p.eligibility.completeness === "unknown" ? "unknown" : "partial";
}
