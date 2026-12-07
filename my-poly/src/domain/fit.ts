// 맞춤도 (matching 3절). 자격 판정 결과를 읽거나 바꾸지 않는다. 신청·선정 확률이 아니다.
// 민감정보, 추론한 필요, 지원 금액은 점수에 넣지 않는다.
import { MATCH_CONFIG as C, RELATED_CATEGORIES, RELATED_GOALS, SITUATION_HELPFUL } from "./config.ts";
import { leaves, type Policy } from "./model/policy.ts";
import { confirmed, type Profile } from "./model/profile.ts";
import { lineage, matchRegion, type RegionDirectory } from "./region.ts";
import { usableForVerdict } from "./verification.ts";

export type FitPart = keyof typeof C.weights;
export type Fit = {
  score: number | null;
  /** 지역을 뺀 점수 (다른 지역 접힌 목록 판단용) */
  scoreWithoutRegion: number | null;
  parts: Partial<Record<FitPart, number>>;
  skipped: FitPart[];
  highRelevance: boolean;
  highWithoutRegion: boolean;
  relatedInterest: boolean;
  otherRegionSignal: boolean;
  configVersion: string;
};

export function userSituations(p: Profile): string[] {
  const out: string[] = [];
  const employment = confirmed(p.employmentStatus);
  if (employment) out.push(employment);
  if (confirmed(p.jobSeeking)) out.push("job_seeking");
  const enrollment = confirmed(p.enrollmentStatus);
  if (enrollment && enrollment !== "not_enrolled") out.push("student");
  if (confirmed(p.startupPreparing)) out.push("startup");
  return out;
}

function situationScore(p: Profile, policy: Policy): number | undefined {
  const mine = userSituations(p);
  if (mine.length === 0) return undefined;
  if (policy.situationTags.length > 0) {
    return policy.situationTags.some((t) => mine.includes(t)) ? C.weights.situation : 0;
  }
  return mine.some((s) => SITUATION_HELPFUL[s]?.includes(policy.categoryPrimary)) ? C.situationMid : 0;
}

function interestScore(p: Profile, policy: Policy): number | undefined {
  if (p.interests.length === 0) return undefined;
  if (p.interests.includes(policy.categoryPrimary)) return C.interest.primary;
  if (policy.categoriesSecondary.some((c) => p.interests.includes(c))) return C.interest.secondary;
  return p.interests.some((i) => RELATED_CATEGORIES[i].includes(policy.categoryPrimary)) ? C.interest.related : 0;
}

function goalScore(p: Profile, policy: Policy): number | undefined {
  if (p.goals.length === 0) return undefined;
  if (policy.goalTags.some((g) => p.goals.includes(g))) return C.weights.goal;
  return p.goals.some((g) => RELATED_GOALS[g].some((r) => policy.goalTags.includes(r))) ? C.goalRelated : 0;
}

function regionScore(p: Profile, policy: Policy, dir: RegionDirectory): { score?: number; otherSignal: boolean } {
  const mine = confirmed(p.residenceRegion);
  if (mine === undefined) return { otherSignal: false };
  const levelScore = (code: string) => (dir.get(code)?.level === "sido" ? C.region.sido : C.region.sigungu);
  const nationwide = policy.delivery === "in_person" ? C.region.nationwideInPerson : C.region.nationwide;

  const residence = leaves(policy.eligibility.required).find(
    (c) => c.kind === "region" && c.value?.basis === "residence" && usableForVerdict(c),
  );
  if (residence?.kind === "region" && residence.value) {
    if (residence.value.scope === "nationwide") return { score: nationwide, otherSignal: false };
    if (residence.value.scope === "restricted") {
      const hit = residence.value.regionCodes.find((t) => matchRegion(dir, mine, [t]).state === "met");
      return { score: hit ? levelScore(hit) : 0, otherSignal: false };
    }
  }
  if (policy.openToOtherRegionsFrom) {
    const local = lineage(dir, mine).includes(policy.openToOtherRegionsFrom);
    return { score: local ? levelScore(policy.openToOtherRegionsFrom) : C.region.otherButOpen, otherSignal: false };
  }
  // 뜻이 확인되지 않은 지역 신호는 관련성에만 쓴다 (matching 4.6).
  if (policy.regionSignal.length > 0) {
    const chain = lineage(dir, mine);
    const hit = policy.regionSignal.find((s) => chain.includes(s) || lineage(dir, s).includes(mine));
    return hit ? { score: levelScore(hit), otherSignal: false } : { score: 0, otherSignal: true };
  }
  return { otherSignal: false };
}

export function evaluateFit(p: Profile, policy: Policy, dir: RegionDirectory): Fit {
  const region = regionScore(p, policy, dir);
  const raw: Record<FitPart, number | undefined> = {
    situation: situationScore(p, policy),
    interest: interestScore(p, policy),
    goal: goalScore(p, policy),
    region: region.score,
  };
  const keys = Object.keys(raw) as FitPart[];
  const total = (use: FitPart[]) => {
    const evaluated = use.filter((k) => raw[k] !== undefined);
    // 상황·관심·목표 중 평가할 수 있는 것이 없으면 점수를 계산하지 않는다 (3.2).
    if (!evaluated.some((k) => k !== "region")) return null;
    const max = evaluated.reduce((sum, k) => sum + C.weights[k], 0);
    return Math.round((evaluated.reduce((sum, k) => sum + raw[k]!, 0) / max) * 100);
  };
  const score = total(keys);
  const scoreWithoutRegion = total(keys.filter((k) => k !== "region"));
  const anchored = raw.situation === C.weights.situation || raw.interest === C.weights.interest;
  return {
    score,
    scoreWithoutRegion,
    parts: Object.fromEntries(keys.filter((k) => raw[k] !== undefined).map((k) => [k, raw[k]])),
    skipped: keys.filter((k) => raw[k] === undefined),
    highRelevance: anchored && score !== null && score >= C.highRelevance,
    highWithoutRegion: anchored && scoreWithoutRegion !== null && scoreWithoutRegion >= C.highRelevance,
    relatedInterest: p.interests.some((i) => RELATED_CATEGORIES[i].includes(policy.categoryPrimary)),
    otherRegionSignal: region.otherSignal,
    configVersion: C.version,
  };
}
