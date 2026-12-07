// 추천 분류와 정렬 (matching 4절). 위에서부터 처음 해당하는 하나에만 넣는다.
import { MATCH_CONFIG } from "./config.ts";
import type { Eligibility } from "./eligibility.ts";
import type { Fit } from "./fit.ts";
import type { Policy } from "./model/policy.ts";
import type { Profile } from "./model/profile.ts";
import type { Reasons } from "./reasons.ts";
import type { Recruit } from "./recruit.ts";

export type Group = "A" | "B" | "C" | "D" | "other_region" | "excluded";
export type ExcludedReason = "closed" | "ineligible" | "low_relevance";

export function classify(
  policy: Policy, profile: Profile, e: Eligibility, fit: Fit, recruit: Recruit,
): { group: Group; excludedReason: ExcludedReason | null } {
  const at = (group: Group, excludedReason: ExcludedReason | null = null) => ({ group, excludedReason });
  if (recruit.status === "closed") return at("excluded", "closed");
  if (e.verdict === "ineligible") {
    const unmet = e.conditions.filter((c) => c.state === "unmet" && !c.alternative);
    return unmet.every((c) => c.changeable) ? at("D") : at("excluded", "ineligible");
  }
  if (fit.otherRegionSignal) return fit.highWithoutRegion ? at("other_region") : at("excluded", "low_relevance");
  if (recruit.status === "upcoming") return at("D");
  if (fit.highRelevance) return at(e.verdict === "eligible" ? "A" : "B");
  const include =
    fit.score === null || fit.score >= MATCH_CONFIG.includeInC || fit.relatedInterest ||
    profile.inferredNeeds.includes(policy.categoryPrimary);
  return include ? at("C") : at("excluded", "low_relevance");
}

export type Evaluation = {
  policyId: string;
  title: string;
  categoryPrimary: Policy["categoryPrimary"];
  isMock: boolean;
  benefitText: string | null;
  /** 거주 지역 제한의 형태 (결과 화면의 거르기용) */
  regionScope: "nationwide" | "local" | "unknown";
  sourceUrl: string;
  verifiedAt: string;
  verdict: Eligibility["verdict"];
  group: Group;
  excludedReason: ExcludedReason | null;
  recruit: Recruit;
  conditions: Eligibility["conditions"];
  fit: Fit;
  reasons: Reasons;
};

const available = (e: Evaluation) => (e.recruit.status === "open" || e.recruit.status === "always" ? 0 : 1);
const checks = (e: Evaluation) => e.conditions.filter((c) => c.state === "needs_check").length;
const late = "9999-99-99";

export function sortGroup(group: Group, list: Evaluation[]): Evaluation[] {
  return [...list].sort((a, b) => {
    const byId = a.policyId.localeCompare(b.policyId);
    if (group === "D") {
      const start = (e: Evaluation) => (e.recruit.status === "upcoming" ? (e.recruit.start ?? late) : late);
      return start(a).localeCompare(start(b)) || byId;
    }
    return (
      (group === "B" ? checks(a) - checks(b) : 0) ||
      available(a) - available(b) ||
      (b.fit.score ?? -1) - (a.fit.score ?? -1) ||
      (a.recruit.end ?? late).localeCompare(b.recruit.end ?? late) ||
      byId
    );
  });
}
