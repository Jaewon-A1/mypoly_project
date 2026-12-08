// 표준 정책 구조 ↔ 데이터베이스 행 (supabase/migrations). 새 데이터 모델이 아니라 저장 형태의 대응이다.
import { type ConditionNode, type Policy, policySchema } from "../../domain/model/policy.ts";
import type { Source, SourceInput } from "../../domain/model/source.ts";

export type SourceRow = {
  id: string; name: string; url: string | null; method: string; is_mock: boolean; enabled: boolean;
  authority: number; attribution: string | null;
};
export type PermissionRow = {
  source_id: string; permission: string; status: string; evidence: string | null; checked_at: string | null;
  checked_by_role: string | null; conditions: string | null;
};
export type PolicyRow = {
  id: string; source_id: string; external_id: string; data_origin: "mock" | "official" | "manual"; type: string;
  title: string; summary: string | null; benefit_text: string | null; situation_tags: string[]; goal_tags: string[];
  audience: string; delivery: string; open_to_other_regions_from: string | null; region_signal: string[];
  apply_period_type: string; apply_start: string | null; apply_end: string | null; apply_end_time: string | null;
  apply_period_text: string | null; apply_first_come: boolean; apply_budget_limited: boolean;
  apply_extension_mentioned: boolean; apply_multiple_rounds: boolean; apply_extended_end: string | null;
  apply_method: string | null; documents: string | null; operator_name: string | null; contact: string | null;
  source_url: string; apply_url: string | null; program_year: number | null; round: number | null;
  collected_at: string; verified_at: string; anomaly: string; eligibility_completeness: string; preferences: string[];
  review_status: string; reviewed_at: string | null; reviewer_role_id: string | null; review_reason: string | null;
  publish_state: "published" | "held" | "withdrawn";
};
export type CategoryRow = { policy_id: string; category_code: string; is_primary: boolean; position: number };
export type ConditionRow = {
  policy_id: string; node_id: string; parent_node_id: string | null; position: number;
  role: "required" | "exclusion"; node_type: "all_of" | "any_of" | "condition"; condition_id: string | null;
  kind: string | null; constraint_state: string | null; value: unknown; original_text: string | null;
  structured_by: string | null; verification_level: number | null; meaning_confirmed: boolean; assumed: boolean;
  anomaly: string;
};
export type EvidenceRow = {
  policy_id: string; node_id: string; position: number; source_id: string; source_field: string; quote: string;
  source_hash: string;
};

export type Snapshot = {
  sources: SourceRow[];
  permissions: PermissionRow[];
  policies: PolicyRow[];
  categories: CategoryRow[];
  conditions: ConditionRow[];
  evidence: EvidenceRow[];
};

export type PolicyRows = Pick<Snapshot, "categories" | "conditions" | "evidence"> & { policy: PolicyRow };

/** 출처 한 곳의 기록 하나를 행으로 바꾼다. 병합된 정책은 받지 않는다. */
export function toRows(p: Policy): PolicyRows {
  const [ref, ...rest] = p.sourceRefs;
  if (!ref || rest.length) throw new Error("출처별 기록만 저장한다");
  const conditions: ConditionRow[] = [];
  const evidence: EvidenceRow[] = [];

  const walk = (node: ConditionNode, role: ConditionRow["role"], parent: string | null, nodeId: string, position: number) => {
    const base = { policy_id: p.id, node_id: nodeId, parent_node_id: parent, position, role };
    if ("allOf" in node || "anyOf" in node) {
      const children = "allOf" in node ? node.allOf : node.anyOf;
      conditions.push({
        ...base, node_type: "allOf" in node ? "all_of" : "any_of", condition_id: null, kind: null, constraint_state: null,
        value: null, original_text: null, structured_by: null, verification_level: null, meaning_confirmed: false,
        assumed: false, anomaly: "none",
      });
      children.forEach((child, i) => walk(child, role, nodeId, `${nodeId}.${i}`, i));
      return;
    }
    conditions.push({
      ...base, node_type: "condition", condition_id: node.id, kind: node.kind, constraint_state: node.constraintState,
      value: node.value ?? null, original_text: node.originalText, structured_by: node.structuredBy,
      verification_level: node.verificationLevel, meaning_confirmed: node.meaningConfirmed, assumed: node.assumed,
      anomaly: node.anomaly,
    });
    node.evidence.forEach((e, i) =>
      evidence.push({
        policy_id: p.id, node_id: nodeId, position: i, source_id: e.sourceId, source_field: e.sourceField,
        quote: e.quote, source_hash: e.sourceHash,
      }));
  };
  p.eligibility.required.forEach((n, i) => walk(n, "required", null, `r${i}`, i));
  p.eligibility.exclusions.forEach((n, i) => walk(n, "exclusion", null, `x${i}`, i));

  const a = p.apply;
  return {
    policy: {
      id: p.id, source_id: ref.sourceId, external_id: ref.externalId, data_origin: p.isMock ? "mock" : "official",
      type: p.type, title: p.title, summary: p.summary, benefit_text: p.benefitText, situation_tags: p.situationTags,
      goal_tags: p.goalTags, audience: p.audience, delivery: p.delivery,
      open_to_other_regions_from: p.openToOtherRegionsFrom, region_signal: p.regionSignal,
      apply_period_type: a.periodType, apply_start: a.start, apply_end: a.end, apply_end_time: a.endTime,
      apply_period_text: a.text, apply_first_come: a.firstCome, apply_budget_limited: a.budgetLimited,
      apply_extension_mentioned: a.extensionMentioned, apply_multiple_rounds: a.multipleRounds,
      apply_extended_end: a.extendedEnd, apply_method: p.applyMethod, documents: p.documents,
      operator_name: p.operatorName, contact: p.contact, source_url: p.sourceUrl, apply_url: p.applyUrl,
      program_year: p.programYear, round: p.round, collected_at: p.collectedAt, verified_at: p.verifiedAt,
      anomaly: p.anomaly, eligibility_completeness: p.eligibility.completeness, preferences: p.eligibility.preferences,
      review_status: p.review.status, reviewed_at: p.review.reviewedAt, reviewer_role_id: p.review.reviewerRoleId,
      review_reason: p.review.reason, publish_state: "published",
    },
    categories: [p.categoryPrimary, ...p.categoriesSecondary].map((category_code, position) => ({
      policy_id: p.id, category_code, is_primary: position === 0, position,
    })),
    conditions,
    evidence,
  };
}

const byPosition = (a: { position: number }, b: { position: number }) => a.position - b.position;

/** 행 → 표준 구조. 스키마를 통과하지 못하면 null (조용히 고쳐 쓰지 않는다). */
export function fromRows(rows: PolicyRows): Policy | null {
  const parsed = parseRows(rows);
  return parsed.success ? parsed.data : null;
}

/** 행을 표준 스키마로 검사한다. 검수 도구가 어느 항목이 틀렸는지 알려 줄 때 쓴다. */
export function parseRows(rows: PolicyRows) {
  const r = rows.policy;
  const build = (row: ConditionRow): ConditionNode => {
    if (row.node_type !== "condition") {
      const children = rows.conditions.filter((c) => c.parent_node_id === row.node_id).sort(byPosition).map(build);
      return row.node_type === "all_of" ? { allOf: children } : { anyOf: children };
    }
    return {
      id: row.condition_id, kind: row.kind, constraintState: row.constraint_state,
      ...(row.value !== null && { value: row.value }),
      originalText: row.original_text, structuredBy: row.structured_by, verificationLevel: row.verification_level,
      meaningConfirmed: row.meaning_confirmed, assumed: row.assumed, anomaly: row.anomaly,
      evidence: rows.evidence.filter((e) => e.node_id === row.node_id).sort(byPosition).map((e) => ({
        sourceId: e.source_id, sourceField: e.source_field, quote: e.quote, sourceHash: e.source_hash,
      })),
    } as unknown as ConditionNode;
  };
  const roots = (role: ConditionRow["role"]) =>
    rows.conditions.filter((c) => c.role === role && c.parent_node_id === null).sort(byPosition).map(build);
  const categories = [...rows.categories].sort(byPosition);

  return policySchema.safeParse({
    id: r.id, isMock: r.data_origin === "mock", type: r.type, title: r.title, summary: r.summary,
    benefitText: r.benefit_text, categoryPrimary: categories.find((c) => c.is_primary)?.category_code,
    categoriesSecondary: categories.filter((c) => !c.is_primary).map((c) => c.category_code),
    situationTags: r.situation_tags, goalTags: r.goal_tags, audience: r.audience, delivery: r.delivery,
    openToOtherRegionsFrom: r.open_to_other_regions_from, regionSignal: r.region_signal,
    apply: {
      periodType: r.apply_period_type, start: r.apply_start, end: r.apply_end, endTime: r.apply_end_time,
      text: r.apply_period_text, firstCome: r.apply_first_come, budgetLimited: r.apply_budget_limited,
      extensionMentioned: r.apply_extension_mentioned, multipleRounds: r.apply_multiple_rounds,
      extendedEnd: r.apply_extended_end,
    },
    applyMethod: r.apply_method, documents: r.documents, operatorName: r.operator_name, contact: r.contact,
    sourceUrl: r.source_url, applyUrl: r.apply_url, sourceRefs: [{ sourceId: r.source_id, externalId: r.external_id }],
    programYear: r.program_year, round: r.round, collectedAt: r.collected_at, verifiedAt: r.verified_at,
    anomaly: r.anomaly,
    eligibility: {
      completeness: r.eligibility_completeness, required: roots("required"), exclusions: roots("exclusion"),
      preferences: r.preferences,
    },
    review: { status: r.review_status, reviewedAt: r.reviewed_at, reviewerRoleId: r.reviewer_role_id, reason: r.review_reason },
  });
}

export function sourceRows(source: Source): { source: SourceRow; permissions: PermissionRow[] } {
  return {
    source: {
      id: source.id, name: source.name, url: null, method: "manual", is_mock: source.isMock, enabled: source.enabled,
      authority: source.authority, attribution: null,
    },
    permissions: Object.entries(source.permissions).map(([permission, v]) => ({
      source_id: source.id, permission, status: v!.status, evidence: v!.evidence, checked_at: v!.checkedAt,
      checked_by_role: v!.checkedByRole, conditions: v!.conditions,
    })),
  };
}

export function toSourceInput(s: SourceRow, permissions: PermissionRow[]): SourceInput {
  return {
    id: s.id, name: s.name, isMock: s.is_mock, enabled: s.enabled, authority: s.authority,
    permissions: Object.fromEntries(
      permissions.filter((p) => p.source_id === s.id).map((p) => [
        p.permission,
        { status: p.status, evidence: p.evidence, checkedAt: p.checked_at, checkedByRole: p.checked_by_role, conditions: p.conditions },
      ]),
    ) as SourceInput["permissions"],
  };
}
