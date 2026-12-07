// 매칭 엔진. 입력(프로필, 정책, 설정, 기준일)만으로 결과를 낸다. DB·네트워크·AI를 부르지 않는다.
import { MATCH_CONFIG } from "./config.ts";
import { evaluateEligibility, type EligibilityContext } from "./eligibility.ts";
import { expand, type Expansion } from "./expansion.ts";
import { evaluateFit } from "./fit.ts";
import { leaves, type Policy } from "./model/policy.ts";
import type { Profile } from "./model/profile.ts";
import { nextQuestions, type Question } from "./questions.ts";
import { classify, sortGroup, type Evaluation } from "./ranking.ts";
import { buildReasons, FINAL_NOTICE } from "./reasons.ts";
import { computeRecruit, type Now } from "./recruit.ts";

export type MatchContext = EligibilityContext & { now: Now };

function regionScope(p: Policy): Evaluation["regionScope"] {
  const regions = leaves(p.eligibility.required).flatMap((c) => (c.kind === "region" && c.value ? [c.value] : []));
  if (regions.some((r) => r.scope === "restricted")) return "local";
  return regions.some((r) => r.scope === "nationwide") ? "nationwide" : "unknown";
}

export function evaluatePolicy(profile: Profile, policy: Policy, ctx: MatchContext): Evaluation {
  // 자격과 맞춤도는 서로의 결과를 받지 않고 따로 계산한 뒤 분류에서만 합친다.
  const eligibility = evaluateEligibility(profile, policy, ctx);
  const fit = evaluateFit(profile, policy, ctx.regions);
  const recruit = computeRecruit(policy.apply, ctx.now);
  const { group, excludedReason } = classify(policy, profile, eligibility, fit, recruit);
  return {
    policyId: policy.id, title: policy.title, categoryPrimary: policy.categoryPrimary, isMock: policy.isMock,
    benefitText: policy.benefitText, regionScope: regionScope(policy),
    sourceUrl: policy.sourceUrl, verifiedAt: policy.verifiedAt,
    verdict: eligibility.verdict, group, excludedReason, recruit, conditions: eligibility.conditions, fit,
    reasons: buildReasons({ policy, profile, eligibility, fit, recruit, group }),
  };
}

export type MatchResult = {
  groups: Record<"A" | "B" | "C" | "D", Evaluation[]>;
  otherRegion: Evaluation[];
  excluded: Record<"ineligible" | "closed" | "lowRelevance", Evaluation[]>;
  expansion: Expansion;
  questions: Question[];
  dataAsOf: string | null;
  configVersion: string;
  notice: string;
};

export function match(profile: Profile, policies: Policy[], ctx: MatchContext): MatchResult {
  const all = policies.map((p) => evaluatePolicy(profile, p, ctx));
  const of = (group: Evaluation["group"]) => sortGroup(group, all.filter((e) => e.group === group));
  const excluded = (reason: Evaluation["excludedReason"]) =>
    sortGroup("excluded", all.filter((e) => e.excludedReason === reason));
  const dataAsOf = policies.map((p) => p.verifiedAt).sort().at(-1) ?? null;
  return {
    groups: { A: of("A"), B: of("B"), C: of("C"), D: of("D") },
    otherRegion: of("other_region"),
    excluded: { ineligible: excluded("ineligible"), closed: excluded("closed"), lowRelevance: excluded("low_relevance") },
    expansion: expand(profile, policies, all, dataAsOf),
    questions: nextQuestions(profile, all),
    dataAsOf,
    configVersion: MATCH_CONFIG.version,
    notice: FINAL_NOTICE,
  };
}
