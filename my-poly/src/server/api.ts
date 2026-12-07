// 내부 API-01~03 (specs/api-spec.md). 요청 내용과 프로필은 저장하지도 기록하지도 않는다.
import { z } from "zod";
import { type EligibilityContext, labelOf } from "../domain/eligibility.ts";
import { match } from "../domain/match.ts";
import { categorySchema } from "../domain/model/common.ts";
import { leaves, type Policy } from "../domain/model/policy.ts";
import { profileSchema } from "../domain/model/profile.ts";
import { computeRecruit, type Now } from "../domain/recruit.ts";
import { FINAL_NOTICE } from "../domain/reasons.ts";
import { matchRegion } from "../domain/region.ts";
import { policyLevel } from "../domain/verification.ts";
import type { LoadResult, PolicyRepository } from "./repositories/mock.ts";

export const MAX_BODY_BYTES = 32 * 1024;

export type ApiDeps = { repository: PolicyRepository; context: EligibilityContext; now: () => Now };

type ErrorCode = "VALIDATION_FAILED" | "NOT_FOUND" | "TOO_LONG" | "DATA_UNAVAILABLE";
const ERRORS: Record<ErrorCode, { status: number; message: string; retryable: boolean }> = {
  VALIDATION_FAILED: { status: 400, message: "입력 형식을 확인해 주세요.", retryable: false },
  NOT_FOUND: { status: 404, message: "정책을 찾을 수 없어요.", retryable: false },
  TOO_LONG: { status: 413, message: "요청이 너무 커요.", retryable: false },
  DATA_UNAVAILABLE: { status: 503, message: "지금은 정책 정보를 제공할 수 없어요. 잠시 후 다시 시도해 주세요.", retryable: true },
};

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** 오류에는 입력값을 담지 않고 필드 이름만 담는다. */
function fail(code: ErrorCode, fields: string[] = []): Response {
  const { status, message, retryable } = ERRORS[code];
  return json({ error: { code, message, fields, retryable } }, status);
}

const invalid = (error: z.ZodError) =>
  fail("VALIDATION_FAILED", [
    ...new Set(
      error.issues.flatMap((i) => (i.code === "unrecognized_keys" ? [] : [i.path.join(".")])).filter(Boolean),
    ),
  ]);

/** 조회 실패와 "결과 없음"을 구분한다 (EX-04-2, T-23). */
async function load(deps: ApiDeps): Promise<LoadResult> {
  try {
    return await deps.repository.load();
  } catch {
    return { status: "unavailable", policies: [] };
  }
}

const dataAsOf = (policies: Policy[]) => policies.map((p) => p.verifiedAt).sort().at(-1) ?? null;

function card(p: Policy, now: Now) {
  return {
    id: p.id, isMock: p.isMock, title: p.title, type: p.type, summary: p.summary,
    categoryPrimary: p.categoryPrimary, operatorName: p.operatorName, benefitText: p.benefitText,
    recruit: computeRecruit(p.apply, now), sourceUrl: p.sourceUrl, verifiedAt: p.verifiedAt,
  };
}

const listQuery = z.strictObject({
  category: categorySchema.optional(),
  regionCode: z.string().max(40).optional(),
  status: z.enum(["upcoming", "open", "always", "closed", "unknown"]).optional(),
  q: z.string().trim().max(40).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export async function listPolicies(request: Request, deps: ApiDeps): Promise<Response> {
  const query = listQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success) return invalid(query.error);
  const data = await load(deps);
  if (data.status === "unavailable") return fail("DATA_UNAVAILABLE");
  const { category, regionCode, status, q, page, pageSize } = query.data;
  const needle = q?.toLowerCase();
  const now = deps.now();
  // 거르기는 목록만 좁힌다. 지역 조건이 확인되지 않은 정책은 빼지 않는다.
  const outside = (p: Policy) =>
    leaves(p.eligibility.required).some(
      (c) => c.kind === "region" && c.value?.basis === "residence" && c.value.scope === "restricted" &&
        matchRegion(deps.context.regions, regionCode!, c.value.regionCodes).state === "unmet",
    );
  const items = data.policies.filter(
    (p) =>
      (!category || p.categoryPrimary === category) &&
      (!status || computeRecruit(p.apply, now).status === status) &&
      (!regionCode || !outside(p)) &&
      (!needle || `${p.title} ${p.summary ?? ""} ${p.benefitText ?? ""}`.toLowerCase().includes(needle)),
  );
  return json({
    items: items.slice((page - 1) * pageSize, page * pageSize).map((p) => card(p, now)),
    total: items.length, page, dataAsOf: dataAsOf(data.policies), partial: data.status === "partial",
  });
}

export async function getPolicy(id: string, deps: ApiDeps): Promise<Response> {
  const data = await load(deps);
  if (data.status === "unavailable") return fail("DATA_UNAVAILABLE");
  const p = data.policies.find((x) => x.id === id);
  if (!p) return fail("NOT_FOUND");
  const conditions = (["required", "exclusions"] as const).flatMap((role) =>
    leaves(p.eligibility[role]).map((c) => ({
      id: c.id, kind: c.kind, label: labelOf(c, role === "required" ? "required" : "exclusion"), role, constraintState: c.constraintState, originalText: c.originalText,
      verificationLevel: c.verificationLevel, anomaly: c.anomaly,
    })),
  );
  return json({
    ...card(p, deps.now()),
    apply: p.apply, applyMethod: p.applyMethod, documents: p.documents,
    contact: p.contact, applyUrl: p.applyUrl, audience: p.audience, conditions, preferences: p.eligibility.preferences,
    verification: {
      level: policyLevel(p), completeness: p.eligibility.completeness, anomaly: p.anomaly,
      reviewStatus: p.review.status, reviewedAt: p.review.reviewedAt,
    },
    notice: FINAL_NOTICE,
  });
}

const matchBody = z.strictObject({
  profile: profileSchema,
  policyIds: z.array(z.string().max(80)).max(200).nullable().default(null),
  include: z.array(z.enum(["excluded"])).max(1).default([]),
});

export async function matchPolicies(request: Request, deps: ApiDeps): Promise<Response> {
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) return fail("TOO_LONG");
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail("VALIDATION_FAILED");
  }
  const body = matchBody.safeParse(raw);
  if (!body.success) return invalid(body.error);
  const data = await load(deps);
  if (data.status === "unavailable") return fail("DATA_UNAVAILABLE");
  const { profile, policyIds, include } = body.data;
  const policies = policyIds ? data.policies.filter((p) => policyIds.includes(p.id)) : data.policies;
  const result = match(profile, policies, { ...deps.context, now: deps.now() });
  return json({
    ...result,
    excluded: include.includes("excluded") ? result.excluded : undefined,
    partial: data.status === "partial",
    isMock: policies.every((p) => p.isMock),
  });
}
