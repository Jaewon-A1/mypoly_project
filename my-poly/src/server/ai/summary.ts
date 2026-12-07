// 추천 결과 전체 요약. 보낼 수 있는 정책이 없거나 실패하면 규칙 문구를 쓴다 (T-39, E-26).
// 판정·분류·순서는 입력으로만 받고 바꾸지 않는다.
import type { MatchResult } from "../../domain/match.ts";
import type { Policy } from "../../domain/model/policy.ts";
import { confirmed, type Profile } from "../../domain/model/profile.ts";
import { lineage, type RegionDirectory } from "../../domain/region.ts";
import { ruleSummary } from "../../shared/summary.ts";
import type { Registry } from "../../ingestion/registry.ts";
import { type LlmProvider, SUMMARIZE_INSTRUCTION, type SummarizeRequest } from "./provider.ts";
import { validateSummary } from "./validate.ts";

export const MAX_SUMMARY_POLICIES = 5;

/** 허용 목록으로만 조립한다. 정확한 나이·시군구·소득·자산·민감정보는 담지 않는다. */
export function buildSummarizeRequest(
  profile: Profile, result: MatchResult, policies: Policy[], registry: Registry, regions: RegionDirectory,
): SummarizeRequest {
  const byId = new Map(policies.map((p) => [p.id, p]));
  const age = confirmed(profile.age);
  const region = confirmed(profile.residenceRegion);
  const allowed = [...result.groups.A, ...result.groups.B, ...result.groups.C]
    .filter((e) => {
      const p = byId.get(e.policyId);
      // 모든 출처의 AI 전송 권한이 확인되고, 민감 조건이 판정에 쓰이지 않은 정책만
      return !!p && p.sourceRefs.every((r) => registry.can(r.sourceId, "ai_transfer")) && !e.conditions.some((c) => c.kind === "other");
    })
    .slice(0, MAX_SUMMARY_POLICIES);
  return {
    instruction: SUMMARIZE_INSTRUCTION,
    situation: {
      ageBand: age === undefined ? null : `${Math.floor(age / 5) * 5}~${Math.floor(age / 5) * 5 + 4}세`,
      sido: region ? (lineage(regions, region).at(-1) ?? null) : null,
      employmentStatus: confirmed(profile.employmentStatus) ?? null,
      interests: profile.interests,
    },
    policies: allowed.map((e) => ({ id: e.policyId, title: e.title, category: e.categoryPrimary, verdict: e.verdict })),
  };
}

export async function summarize(
  request: SummarizeRequest, result: MatchResult, provider: LlmProvider, timeoutMs = 20_000,
): Promise<{ source: "rules" | "ai"; text: string }> {
  const rules = { source: "rules" as const, text: ruleSummary(result) };
  if (request.policies.length === 0) return rules;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const raw = await Promise.race([
      provider.summarize(request, controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(new Error("timeout")); }, timeoutMs);
      }),
    ]);
    const titles = Object.values(result.groups).flat().map((e) => e.title);
    const text = validateSummary(raw, request.policies, titles);
    return text ? { source: "ai", text } : rules;
  } catch {
    return rules;
  } finally {
    clearTimeout(timer);
  }
}
