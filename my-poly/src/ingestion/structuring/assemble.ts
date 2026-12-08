// 검증한 결과를 검수 초안의 저장 행 형태로 만든다. 확정(L4·complete·게시)은 만들지 않는다.
import type { ConditionRow, EvidenceRow, PolicyRows } from "../../server/repositories/rows.ts";
import type { NormalizedDocument, Span } from "./document.ts";
import type { Validated } from "./validate.ts";

const EXCLUDES = /제외|불가|없습니다|받을 수 없/;

/** base는 지금의 정책 행(새 정책이면 보류 상태로 만든 행)이다. */
export function assemble(doc: NormalizedDocument, result: Validated, base: PolicyRows): PolicyRows {
  const id = base.policy.id;
  const conditions: ConditionRow[] = [];
  const evidence: EvidenceRow[] = [];
  const nodeIds = new Map(result.nodes.map((n, i) => [n.id, `a${i + 1}`]));
  const positions = new Map<string, number>();
  const position = (role: string, parent: string | null) => {
    const key = `${role}|${parent}`;
    positions.set(key, (positions.get(key) ?? -1) + 1);
    return positions.get(key)!;
  };
  const cite = (nodeId: string, spans: Span[]) => spans.forEach((s, i) => evidence.push({
    policy_id: id, node_id: nodeId, position: i, source_id: base.policy.source_id, source_field: s.field, quote: s.text, source_hash: doc.hash,
  }));
  const leaf = {
    structured_by: "ai", meaning_confirmed: false, assumed: false,
  } as const;
  const preferences: string[] = [];

  for (const n of result.nodes) {
    // 우대 조건은 판정에 쓰지 않는다.
    if (n.role === "preferred") {
      if (n.type === "condition") preferences.push(...n.spans.map((s) => s.text));
      continue;
    }
    const nodeId = nodeIds.get(n.id)!;
    const parent = n.parentId === null ? null : nodeIds.get(n.parentId)!;
    const row = { policy_id: id, node_id: nodeId, parent_node_id: parent, position: position(n.role, parent), role: n.role };
    if (n.type !== "condition") {
      conditions.push({ ...row, node_type: n.type, condition_id: null, kind: null, constraint_state: null, value: null, original_text: null, structured_by: null, verification_level: null, meaning_confirmed: false, assumed: false, anomaly: "none" });
      continue;
    }
    conditions.push({
      ...row, ...leaf, node_type: "condition", condition_id: `${id}-${nodeId}`, kind: n.kind, constraint_state: n.state, value: n.value,
      original_text: n.summary, verification_level: n.level, anomaly: n.conflict ? "conflict" : "none",
    });
    cite(nodeId, n.spans);
  }

  // 연결하지 못한 문장은 "확인 필요" 조건으로 남긴다. 빠뜨리면 자격이 조용히 넓어진다.
  result.missing.forEach((span, i) => {
    const role = EXCLUDES.test(span.text) ? "exclusion" : "required";
    const nodeId = `m${i + 1}`;
    conditions.push({
      policy_id: id, node_id: nodeId, parent_node_id: null, position: position(role, null), role, node_type: "condition",
      condition_id: `${id}-${nodeId}`, kind: "other", constraint_state: "text_only", value: null, original_text: span.text,
      ...leaf, verification_level: 2, anomaly: "none",
    });
    cite(nodeId, [span]);
  });

  const p = result.period;
  return {
    policy: {
      ...base.policy,
      title: doc.title, benefit_text: result.benefitText, apply_method: result.applyMethod,
      apply_period_type: p.type, apply_start: p.start, apply_end: p.end, apply_end_time: null, apply_period_text: p.text,
      apply_budget_limited: p.budgetLimited, apply_extended_end: null, source_url: doc.sourceUrl, collected_at: doc.collectedAt, verified_at: doc.collectedAt,
      eligibility_completeness: conditions.length ? "partial" : "unknown", preferences, review_status: "not_reviewed",
      reviewed_at: null, reviewer_role_id: null,
    },
    categories: base.categories,
    conditions,
    evidence,
  };
}
