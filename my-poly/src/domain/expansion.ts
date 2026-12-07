// 결과 부족 대응 (matching 5절, FR-09). 보여주는 범위만 넓히고 판정·점수·분류는 바꾸지 않는다.
import { MATCH_CONFIG, RELATED_CATEGORIES } from "./config.ts";
import type { Policy } from "./model/policy.ts";
import type { Profile } from "./model/profile.ts";
import { fieldsToCheck } from "./questions.ts";
import type { Evaluation } from "./ranking.ts";

export type ExpansionStep = "related_category" | "nationwide" | "open_to_other_region" | "general_audience" | "program_or_center" | "upcoming";

export type Expansion = {
  applied: boolean;
  items: { policyId: string; step: ExpansionStep }[];
  /** 추가 정보를 알려 주면 판정이 달라질 수 있는 항목, 우선순위 순 */
  fieldsToCheck: string[];
  shortage: { message: string; dataAsOf: string | null; policyCount: number } | null;
};

function stepFor(profile: Profile, p: Policy, e: Evaluation): ExpansionStep | null {
  if (profile.interests.some((i) => RELATED_CATEGORIES[i].includes(p.categoryPrimary))) return "related_category";
  if (e.conditions.some((c) => c.kind === "region" && c.state === "none")) return "nationwide";
  // 타 지역은 거주자 외 이용이 확인된 것만 (AC-09-3)
  if (p.openToOtherRegionsFrom) return "open_to_other_region";
  if (p.audience === "general") return "general_audience";
  if (p.type !== "policy") return "program_or_center";
  if (e.recruit.status === "upcoming") return "upcoming";
  return null;
}

export function expand(profile: Profile, policies: Policy[], all: Evaluation[], dataAsOf: string | null): Expansion {
  const strong = all.filter((e) => e.group === "A" || e.group === "B").length;
  const applied = strong < MATCH_CONFIG.expansionThreshold;
  const byId = new Map(policies.map((p) => [p.id, p]));
  const items = !applied
    ? []
    : all
        .filter((e) => e.group === "C" || e.group === "D" || e.excludedReason === "low_relevance")
        // 다른 지역 신호 정책은 확장으로 끌어오지 않는다.
        .filter((e) => !e.fit.otherRegionSignal)
        .flatMap((e) => {
          const step = stepFor(profile, byId.get(e.policyId)!, e);
          return step ? [{ policyId: e.policyId, step }] : [];
        })
        .sort((a, b) => a.policyId.localeCompare(b.policyId));
  const short = applied && strong + items.length < MATCH_CONFIG.expansionThreshold;
  return {
    applied,
    items,
    fieldsToCheck: fieldsToCheck(profile, all),
    shortage: short ? { message: "현재 확인된 정책이 많지 않아요", dataAsOf, policyCount: policies.length } : null,
  };
}
