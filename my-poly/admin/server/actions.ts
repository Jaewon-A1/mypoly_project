// 검수 앱의 쓰기. 입력을 검증하고 DB 함수만 호출한다. 권한·번호·상태는 DB가 다시 확인한다.
import { z } from "zod";
import { VALUE_SCHEMAS } from "../../src/domain/model/policy.ts";
import { quotedIn } from "../../src/domain/text.ts";
import { parseRows, type PolicyRows } from "../../src/server/repositories/rows.ts";
import { CHECKLIST, type ChecklistKey } from "../checklist.ts";
import { ACTOR, asRole, type Query, type Role } from "./db.ts";
import { checkTree, editTree, newNodeId, TreeError } from "./tree.ts";

const id = z.string().min(1).max(100);
const draft = { draftId: z.number().int().positive(), version: z.number().int().positive() };
const text = z.string().max(4000);
const nullable = text.transform((v) => v.trim() || null);
const day = z.union([z.iso.date(), z.literal("")]).transform((v) => v || null);
type Kind = keyof typeof VALUE_SCHEMAS;
const kind = z.enum(Object.keys(VALUE_SCHEMAS) as [Kind, ...Kind[]]);
const state = z.enum(["none", "specified", "text_only", "unknown"]);
const evidenceList = z.array(z.strictObject({ quote: text, sourceField: z.string().max(100) })).max(10);
/** 근거 편집기는 목록을 JSON 문자열 하나로 보낸다. */
const evidenceText = z.string().max(20_000).transform((value, ctx) => {
  try {
    return evidenceList.parse(JSON.parse(value || "[]"));
  } catch {
    ctx.addIssue({ code: "custom", message: "근거 형식 오류" });
    return z.NEVER;
  }
});
const evidence = { originalText: nullable, evidence: evidenceText };
const groupType = z.enum(["all_of", "any_of"]);

export const actionSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("start"), policyId: id, revision: z.number().int().nonnegative() }),
  z.strictObject({
    type: z.literal("save"), policyId: id, ...draft,
    fields: z.strictObject({
      title: text.min(1), summary: nullable, benefitText: nullable, applyMethod: nullable,
      periodType: z.enum(["fixed", "always", "closed", "unknown"]), start: day, end: day,
    }).optional(),
    condition: z.strictObject({ conditionId: id, constraintState: state, value: text, ...evidence }).optional(),
    added: z.strictObject({ role: z.enum(["required", "exclusion"]), kind, constraintState: state, value: text, ...evidence }).optional(),
  }),
  z.strictObject({
    type: z.literal("structure"), policyId: id, ...draft, op: z.enum(["delete", "wrap", "unwrap", "setType", "move"]), nodeId: id,
    groupType: groupType.optional(),
    /** "required" | "exclusion" 이면 그 최상위, 아니면 묶음의 노드 ID */
    to: id.optional(), confirm: z.boolean().optional(),
  }),
  z.strictObject({ type: z.literal("submit"), ...draft }),
  z.strictObject({ type: z.literal("discard"), ...draft, confirm: z.literal(true) }),
  z.strictObject({
    type: z.literal("reviewCondition"), ...draft, conditionId: id,
    result: z.enum(["approved", "needs_check", "no_evidence", "rejected"]), sourceConfirmed: z.boolean(), reason: z.string().max(500),
  }),
  z.strictObject({ type: z.literal("completeReview"), ...draft, unconfirmed: z.number().int().nonnegative(), complete: z.boolean(), confirm: z.literal(true),
    checklist: z.strictObject(Object.fromEntries(Object.keys(CHECKLIST).map((k) => [k, z.literal(true)])) as Record<ChecklistKey, z.ZodLiteral<true>>) }),
  z.strictObject({ type: z.literal("returnDraft"), ...draft, reason: z.string().trim().min(1).max(500) }),
  z.strictObject({ type: z.literal("approve"), ...draft, revision: z.number().int().nonnegative(), confirm: z.literal(true) }),
  z.strictObject({ type: z.literal("stop"), policyId: id, to: z.enum(["held", "withdrawn"]), reason: z.string().max(500), confirm: z.literal(true) }),
]);
export type Action = z.infer<typeof actionSchema>;

export type Result = { status: 200 } | { status: 400 | 403 | 404 | 409 | 422 | 503; message: string; issues?: string[] };

class Refused extends Error {
  readonly result: Result;
  constructor(status: 404 | 409 | 422, message: string, issues?: string[]) {
    super(message);
    this.result = { status, message, ...(issues && { issues }) };
  }
}
export const CONFLICT = "다른 변경이 먼저 저장됐어요. 최신 내용을 불러와 다시 확인해 주세요.";

async function openDraft(query: Query, draftId: number, version: number) {
  const [row] = await query<{ content: PolicyRows; policy_id: string; draft_version: number }>(
    "select content, policy_id, draft_version from mypoly.policy_drafts where id = $1 and state in ('draft', 'submitted', 'reviewed')", [draftId]);
  if (!row || row.draft_version !== version) throw new Refused(409, CONFLICT);
  return row;
}
const record = async (query: Query, policyId: string) =>
  (await query<{ raw: Record<string, string> | null; content_hash: string }>(
    "select raw, content_hash from mypoly.policy_source_records where policy_id = $1 order by last_seen_at desc limit 1", [policyId]))[0];

function parseValue(kindName: Kind, raw: string, constraintState: string): unknown {
  const refuse = (issues: string[]) => new Refused(422, "조건 값을 확인해 주세요.", issues);
  if (!raw.trim()) {
    if (constraintState === "specified") throw refuse(["'값이 정해진 조건'에는 값이 필요해요."]);
    return null;
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw refuse(["값의 형식(JSON)이 올바르지 않아요."]);
  }
  const parsed = VALUE_SCHEMAS[kindName].safeParse(data);
  if (!parsed.success) throw refuse(parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".") || "값"}: ${i.message}`));
  return parsed.data;
}

/** 그 조건의 근거를 입력한 목록으로 바꾼다. 빈 줄은 뺀다. 그대로인 근거는 확인했던 원문 버전을 유지한다. */
function evidenceFor(content: PolicyRows, policyId: string, nodeId: string, list: z.infer<typeof evidenceList>, hash: string): PolicyRows["evidence"] {
  const rest = content.evidence.filter((e) => e.node_id !== nodeId);
  const before = content.evidence.filter((e) => e.node_id === nodeId);
  const next = list.filter((e) => e.quote.trim()).map((e, position) => {
    const sourceField = e.sourceField || "원문";
    const same = before.find((b) => b.quote === e.quote && b.source_field === sourceField);
    return { policy_id: policyId, node_id: nodeId, position, source_id: content.policy.source_id, source_field: sourceField, quote: e.quote, source_hash: same?.source_hash ?? hash };
  });
  return [...rest, ...next];
}

function patch(content: PolicyRows, action: Extract<Action, { type: "save" }>, hash: string): PolicyRows {
  const next = structuredClone(content);
  const f = action.fields;
  if (f) {
    Object.assign(next.policy, {
      title: f.title, summary: f.summary, benefit_text: f.benefitText, apply_method: f.applyMethod,
      apply_period_type: f.periodType, apply_start: f.start, apply_end: f.end,
    });
  }
  const c = action.condition;
  if (c) {
    const row = next.conditions.find((x) => x.condition_id === c.conditionId);
    if (!row) throw new Refused(404, "조건을 찾을 수 없어요.");
    row.constraint_state = c.constraintState;
    row.value = parseValue(row.kind as Kind, c.value, c.constraintState);
    row.original_text = c.originalText;
    next.evidence = evidenceFor(next, action.policyId, row.node_id, c.evidence, hash);
  }
  const a = action.added;
  if (a) {
    const roots = next.conditions.filter((x) => x.role === a.role && x.parent_node_id === null);
    const position = roots.reduce((n, x) => Math.max(n, x.position + 1), 0);
    const nodeId = newNodeId(next.conditions);
    next.conditions.push({
      policy_id: action.policyId, node_id: nodeId, parent_node_id: null, position, role: a.role, node_type: "condition",
      condition_id: `${action.policyId}-${a.kind}-${nodeId}`, kind: a.kind, constraint_state: a.constraintState,
      value: parseValue(a.kind, a.value, a.constraintState), original_text: a.originalText, structured_by: "manual",
      verification_level: 2, meaning_confirmed: false, assumed: false, anomaly: "none",
    });
    next.evidence = evidenceFor(next, action.policyId, nodeId, a.evidence, hash);
  }
  checkContent(next);
  return next;
}

/** 저장 전에 트리와 표준 스키마를 검사한다. 완전성과 검증 수준은 DB가 다시 정한다. */
function checkContent(next: PolicyRows): void {
  const tree = checkTree(next.conditions);
  if (tree.length) throw new Refused(422, "저장하지 않았어요. 조건 구조를 확인해 주세요.", tree.slice(0, 3));
  const completeness = next.policy.eligibility_completeness === "complete" ? "partial" : next.policy.eligibility_completeness;
  const checked = parseRows({ ...next, policy: { ...next.policy, eligibility_completeness: completeness } });
  if (!checked.success) {
    throw new Refused(422, "저장하지 않았어요. 입력을 확인해 주세요.", checked.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`));
  }
}

const ROLE: Record<Action["type"], Role> = {
  start: "mypoly_editor", save: "mypoly_editor", structure: "mypoly_editor", submit: "mypoly_editor", discard: "mypoly_editor",
  reviewCondition: "mypoly_reviewer", completeReview: "mypoly_reviewer", returnDraft: "mypoly_reviewer",
  approve: "mypoly_publisher", stop: "mypoly_publisher",
};

async function run(query: Query, action: Action): Promise<void> {
  switch (action.type) {
    case "start":
      await query("select mypoly.create_draft($1, $2, mypoly.current_content($1), $3)", [action.policyId, action.revision, ACTOR]);
      return;
    case "save": {
      const open = await openDraft(query, action.draftId, action.version);
      if (open.policy_id !== action.policyId) throw new Refused(404, "초안을 찾을 수 없어요.");
      const next = patch(open.content, action, (await record(query, action.policyId))?.content_hash ?? "no-original");
      await query("select mypoly.save_draft($1, $2, $3, $4)", [action.draftId, action.version, JSON.stringify(next), ACTOR]);
      return;
    }
    case "structure": {
      const open = await openDraft(query, action.draftId, action.version);
      if (open.policy_id !== action.policyId) throw new Refused(404, "초안을 찾을 수 없어요.");
      // 지우면 신청 자격의 범위가 달라지므로 확인을 요구한다.
      if (action.op === "delete" && !action.confirm) throw new Refused(422, "삭제하려면 확인해 주세요.");
      const top = action.to === "required" || action.to === "exclusion";
      let next: PolicyRows;
      try {
        next = editTree(open.content,
          action.op === "move" ? { op: "move", nodeId: action.nodeId, parentId: top || !action.to ? null : action.to, role: action.to === "exclusion" ? "exclusion" : "required" }
          : action.op === "wrap" || action.op === "setType" ? { op: action.op, nodeId: action.nodeId, groupType: action.groupType ?? "all_of" }
          : { op: action.op, nodeId: action.nodeId });
      } catch (e) {
        if (e instanceof TreeError) throw new Refused(422, e.message);
        throw e;
      }
      checkContent(next);
      await query("select mypoly.save_draft($1, $2, $3, $4)", [action.draftId, action.version, JSON.stringify(next), ACTOR]);
      return;
    }
    case "submit":
      await query("select mypoly.submit_draft($1, $2)", [action.draftId, action.version]);
      return;
    case "discard":
      await query("select mypoly.discard_draft($1, $2, $3)", [action.draftId, action.version, ACTOR]);
      return;
    case "reviewCondition": {
      if (action.result === "approved") {
        // VC-01: 근거 인용이 보관된 원문의 그 항목에 그대로 있어야 승인한다.
        const open = await openDraft(query, action.draftId, action.version);
        const row = open.content.conditions.find((c) => c.condition_id === action.conditionId);
        if (!row) throw new Refused(404, "조건을 찾을 수 없어요.");
        const quotes = open.content.evidence.filter((e) => e.node_id === row.node_id);
        const original = (await record(query, open.policy_id))?.raw;
        if (!original) throw new Refused(422, "원문을 확인할 수 없어 승인할 수 없어요.");
        if (!quotes.length || !quotes.every((e) => quotedIn(original[e.source_field], e.quote))) {
          throw new Refused(422, "근거 문장이 지정한 원문 항목에 그대로 있지 않아 승인할 수 없어요.");
        }
      }
      await query("select mypoly.review_condition($1, $2, $3, $4, $5, $6, $7)",
        [action.draftId, action.version, action.conditionId, action.result, action.sourceConfirmed, action.reason, ACTOR]);
      return;
    }
    case "completeReview":
      await query("select mypoly.review_draft($1, $2, true, $3, $4, null, $5)", [action.draftId, action.version, action.unconfirmed, action.complete, ACTOR]);
      return;
    case "returnDraft":
      await query("select mypoly.review_draft($1, $2, false, 0, false, $3, $4)", [action.draftId, action.version, action.reason, ACTOR]);
      return;
    case "approve":
      await query("select mypoly.apply_draft($1, $2, $3, $4)", [action.draftId, action.version, action.revision, ACTOR]);
      return;
    case "stop":
      await query("select mypoly.stop_publication($1, $2, $3, $4)", [action.policyId, action.to, action.reason, ACTOR]);
  }
}

// DB 오류 문장은 식별자를 담을 수 있어 그대로 내보내지 않는다.
const MESSAGES: [string, string][] = [
  ["source changed", "초안을 만든 뒤 원문이 바뀌었어요. 초안을 버리고 새로 만들어 다시 검수해 주세요."],
  ["confirmed comparison", "원문과 대조했는지 확인해 주세요."],
  ["needs evidence", "원문 근거가 있어야 해요."],
  ["permission is not allowed", "출처의 이용 권한이 없어 게시할 수 없어요."],
  ["not reviewed", "전체 검수를 마친 초안만 게시할 수 있어요."],
  ["needs a reason", "사유를 적어 주세요."],
  ["refusal_needs_reason", "사유를 적어 주세요."],
  ["every condition at level 4", "모든 조건이 L4일 때만 '전체 조건 확정'을 할 수 있어요."],
  ["one_open_draft", "이미 진행 중인 초안이 있어요."],
  ["not waiting for review", "검수 대기 상태의 초안이 아니에요."],
  ["cannot be submitted", "검수를 요청할 수 없는 상태예요."],
];

function failure(error: unknown): Result {
  if (error instanceof Refused) return error.result;
  const e = error as { code?: string; message?: string; constraint?: string };
  const found = MESSAGES.find(([key]) => `${e.message} ${e.constraint}`.includes(key))?.[1];
  switch (e.code) {
    case "MP409": return { status: 409, message: found ?? CONFLICT };
    case "MP403": case "42501": return { status: 403, message: found ?? "이 작업은 허용되지 않아요." };
    case "MP422": case "P0001": case "23514": return { status: 422, message: found ?? "지금 상태에서는 할 수 없어요." };
    case "23505": return { status: 409, message: found ?? CONFLICT };
    case "55P03": case "40P01": case "40001": return { status: 503, message: "다른 작업과 겹쳤어요. 잠시 뒤 다시 시도해 주세요." };
    default: return { status: 503, message: "저장하지 못했어요. DB 연결을 확인해 주세요." };
  }
}

export async function execute(input: unknown): Promise<Result> {
  const parsed = actionSchema.safeParse(input);
  if (!parsed.success) return { status: 400, message: "입력이 올바르지 않아요.", issues: parsed.error.issues.slice(0, 5).map((i) => i.path.join(".")) };
  try {
    await asRole(ROLE[parsed.data.type], (query) => run(query, parsed.data), true);
    return { status: 200 };
  } catch (error) {
    return failure(error);
  }
}
