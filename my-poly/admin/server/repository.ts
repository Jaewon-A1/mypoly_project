// 검수 앱의 조회. 목록의 거르기·정렬·쪽 나누기는 서버에서 하고 브라우저에는 한 쪽만 보낸다.
import { PERMISSIONS } from "../../src/domain/model/source.ts";
import type { ApplyInfo } from "../../src/domain/model/policy.ts";
import { computeRecruit, type RecruitStatus, seoulNow } from "../../src/domain/recruit.ts";
import type { PolicyRows } from "../../src/server/repositories/rows.ts";
import { asRole, type Query } from "./db.ts";

export const PAGE_SIZE = 20;
export type DraftState = "draft" | "submitted" | "reviewed";
export type Item = {
  id: string; title: string; sourceId: string; category: string; publishState: "published" | "held" | "withdrawn";
  visible: boolean; reviewStatus: string; draftState: DraftState | null; minLevel: number | null; unconfirmed: number;
  regions: string[]; nationwide: boolean; recruit: RecruitStatus; deadline: string | null; anomaly: boolean; updatedAt: string; tier: number;
};

type Row = {
  id: string; title: string; source_id: string; category: string | null; publish_state: Item["publishState"]; visible: boolean;
  review_status: string; draft_state: DraftState | null; min_level: number | null; unconfirmed: number; regions: string[] | null;
  nationwide: boolean; anomaly: boolean; updated_at: Date; apply: ApplyInfo;
};

const ITEMS = `
  select p.id, p.title, p.source_id, p.publish_state, p.review_status,
    (select category_code from mypoly.policy_categories c where c.policy_id = p.id and c.is_primary) as category,
    p.publish_state = 'published' and mypoly.can(p.source_id, 'collect') and mypoly.can(p.source_id, 'store')
      and mypoly.can(p.source_id, 'process') and mypoly.can(p.source_id, 'publish') as visible,
    d.state as draft_state,
    (select min(c.verification_level) from mypoly.policy_conditions c where c.policy_id = p.id and c.node_type = 'condition') as min_level,
    (select count(*)::int from mypoly.policy_conditions c where c.policy_id = p.id and c.node_type = 'condition' and c.verification_level < 4) as unconfirmed,
    (select array_agg(distinct r) from mypoly.policy_conditions c, jsonb_array_elements_text(c.value -> 'regionCodes') r
      where c.policy_id = p.id and c.kind = 'region' and c.value is not null) as regions,
    exists (select 1 from mypoly.policy_conditions c where c.policy_id = p.id and c.kind = 'region' and c.value ->> 'scope' = 'nationwide') as nationwide,
    (p.anomaly <> 'none' or exists (select 1 from mypoly.policy_conditions c where c.policy_id = p.id and c.anomaly <> 'none')) as anomaly,
    greatest(p.updated_at, coalesce((select max(at) from mypoly.draft_events e where e.policy_id = p.id), p.updated_at)) as updated_at,
    jsonb_build_object('periodType', p.apply_period_type, 'start', p.apply_start, 'end', p.apply_end, 'endTime', p.apply_end_time, 'text', p.apply_period_text,
      'firstCome', p.apply_first_come, 'budgetLimited', p.apply_budget_limited, 'extensionMentioned', p.apply_extension_mentioned,
      'multipleRounds', p.apply_multiple_rounds, 'extendedEnd', p.apply_extended_end) as apply
  from mypoly.policies p
  left join mypoly.policy_drafts d on d.policy_id = p.id and d.state in ('draft', 'submitted', 'reviewed')`;

const INTEREST = ["jobs", "housing", "finance"];

/** policy-processing 7.2: ① 모집 중 전국 ② 경기 ③ 광명·안양 ④ 신청 예정 ⑤ 기타, 마감은 ⑥ */
function tier(row: Row, recruit: RecruitStatus): number {
  if (recruit === "closed") return 6;
  if (recruit === "upcoming") return 4;
  if (recruit !== "open" && recruit !== "always") return 5;
  if (row.nationwide) return 1;
  const regions = row.regions ?? [];
  if (regions.includes("GG")) return 2;
  return regions.some((r) => r === "GG-GWANGMYEONG" || r === "GG-ANYANG") ? 3 : 5;
}

async function items(query: Query): Promise<Item[]> {
  const now = seoulNow();
  return (await query<Row>(ITEMS)).map((row) => {
    const recruit = computeRecruit(row.apply, now);
    return {
      id: row.id, title: row.title, sourceId: row.source_id, category: row.category ?? "etc", publishState: row.publish_state, visible: row.visible,
      reviewStatus: row.review_status, draftState: row.draft_state, minLevel: row.min_level, unconfirmed: row.unconfirmed,
      regions: row.regions ?? [], nationwide: row.nationwide, recruit: recruit.status, deadline: recruit.end, anomaly: row.anomaly,
      updatedAt: row.updated_at.toISOString(), tier: tier(row, recruit.status),
    };
  }).sort((a, b) => a.tier - b.tier || Number(b.anomaly) - Number(a.anomaly)
    || Number(INTEREST.includes(b.category)) - Number(INTEREST.includes(a.category))
    || (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") || a.id.localeCompare(b.id));
}

export type Filters = { q?: string; category?: string; source?: string; region?: string; draft?: string; publish?: string; recruit?: string; review?: string };

/** 목록의 거르기와 대시보드의 숫자는 같은 정의를 쓴다. */
export function matches(item: Item, f: Filters): boolean {
  return (!f.q || item.title.toLowerCase().includes(f.q.toLowerCase()))
    && (!f.category || item.category === f.category)
    && (!f.source || item.sourceId === f.source)
    && (!f.region || (f.region === "nationwide" ? item.nationwide : item.regions.includes(f.region)))
    && (!f.draft || (f.draft === "none" ? item.draftState === null : item.draftState === f.draft))
    && (!f.review || item.reviewStatus === f.review)
    && (!f.publish || (f.publish === "visible" ? item.visible : item.publishState === f.publish))
    // 기본 목록은 마감 정책을 뺀다. "all"이면 포함한다.
    && (f.recruit === "all" || (f.recruit ? item.recruit === f.recruit : item.recruit !== "closed"));
}

export async function listPolicies(filters: Filters, page: number) {
  return asRole("mypoly_editor", async (query) => {
    const all = await items(query);
    const found = all.filter((i) => matches(i, filters));
    const pages = Math.max(1, Math.ceil(found.length / PAGE_SIZE));
    const current = Math.min(Math.max(1, page || 1), pages);
    return {
      items: found.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE), total: found.length, page: current, pages,
      sources: [...new Set(all.map((i) => i.sourceId))].sort(), regions: [...new Set(all.flatMap((i) => i.regions))].sort(),
    };
  });
}

export type HistoryEntry = { at: string; policyId: string; kind: string; actor: string | null; detail: string };

// 조건 검수는 두 번째 갈래가 자세히 보여주므로 초안 이력의 같은 사건은 뺀다.
const HISTORY = `
  select * from (
    select at, policy_id, event as kind, actor_role as actor, concat_ws(' · ', '초안 버전 ' || draft_version, '공개본 번호 ' || policy_revision, note) as detail
      from mypoly.draft_events where event <> 'condition_reviewed'
    union all
    select r.reviewed_at, d.policy_id, 'condition_' || r.result, r.reviewer_role,
      concat_ws(' · ', '조건 ' || r.condition_id, 'L' || r.level_before || ' → L' || r.level_after, '대상 개정 ' || r.base_revision, r.reason)
      from mypoly.draft_condition_reviews r join mypoly.policy_drafts d on d.id = r.draft_id
    union all
    select changed_at, policy_id, 'publish_' || to_state, actor_role, concat_ws(' · ', from_state || ' → ' || to_state, reason) from mypoly.publish_events
    union all
    select at, policy_id, 'source_changed', 'source-monitor', concat_ws(' · ', '바뀐 항목: ' || array_to_string(changed_fields, ', '), '근거가 사라진 조건 ' || cardinality(invalid_conditions) || '건', case when held then '공개 보류' end) from mypoly.source_changes
  ) h where ($1::text is null or policy_id = $1) order by at desc limit $2`;

const history = async (query: Query, policyId: string | null, limit: number): Promise<HistoryEntry[]> =>
  (await query<{ at: Date; policy_id: string; kind: string; actor: string | null; detail: string }>(HISTORY, [policyId, limit]))
    .map((r) => ({ at: r.at.toISOString(), policyId: r.policy_id, kind: r.kind, actor: r.actor, detail: r.detail }));

export async function recentHistory(policyId: string | null = null, limit = 100) {
  return asRole("mypoly_editor", (query) => history(query, policyId, limit));
}

export type Permission = { permission: string; status: string; evidence: string | null; checkedAt: string | null };
export type SourceStatus = { id: string; name: string; isMock: boolean; enabled: boolean; permissions: Permission[]; publishable: boolean; revoked: boolean; policies: number };

async function sources(query: Query): Promise<SourceStatus[]> {
  const rows = await query<{ id: string; name: string; is_mock: boolean; enabled: boolean; policies: number; permissions: Permission[]; revoked: boolean }>(`
    select s.id, s.name, s.is_mock, s.enabled,
      (select count(*)::int from mypoly.policies p where p.source_id = s.id) as policies,
      coalesce((select jsonb_agg(jsonb_build_object('permission', x.permission, 'status', x.status, 'evidence', x.evidence, 'checkedAt', x.checked_at))
        from mypoly.source_permissions x where x.source_id = s.id), '[]') as permissions,
      exists (select 1 from mypoly.source_permissions x where x.source_id = s.id and x.status = 'forbidden') as revoked
    from mypoly.sources s order by s.id`);
  return rows.map((r) => ({
    id: r.id, name: r.name, isMock: r.is_mock, enabled: r.enabled,
    // 기록이 없는 권한은 미확인이다. 빠뜨리지 않고 여섯 가지를 모두 보여준다.
    permissions: PERMISSIONS.map((name) => r.permissions.find((x) => x.permission === name) ?? { permission: name, status: "unconfirmed", evidence: null, checkedAt: null }), revoked: r.revoked, policies: r.policies,
    publishable: r.enabled && ["collect", "store", "process", "publish"].every((p) => r.permissions.some((x) => x.permission === p && x.status === "allowed")),
  }));
}

export async function listSources() {
  return asRole("mypoly_editor", sources);
}

export async function overview() {
  return asRole("mypoly_editor", async (query) => {
    const all = await items(query);
    const count = (f: Filters) => all.filter((i) => matches(i, { recruit: "all", ...f })).length;
    return {
      counts: {
        total: all.length, submitted: count({ draft: "submitted" }), editing: count({ draft: "draft" }), awaitingApproval: count({ draft: "reviewed" }),
        reviewDone: count({ review: "done" }), visible: count({ publish: "visible" }), held: count({ publish: "held" }), withdrawn: count({ publish: "withdrawn" }),
        sourcesToCheck: (await sources(query)).filter((s) => !s.publishable).length,
      },
      // 우선 검수: 마감이 아니고, 전체 검수를 마치지 않았거나 진행 중인 초안이 있는 것
      priority: all.filter((i) => i.tier < 6 && (i.reviewStatus !== "done" || i.draftState !== null)).slice(0, 8),
      recent: await history(query, null, 10),
    };
  });
}

export type Draft = { id: number; state: DraftState; version: number; baseRevision: number; content: PolicyRows; stale: boolean; sourceStale: boolean };
export type Structuring = {
  status: string; provider: string; model: string; promptVersion: string; error: string | null; at: string;
  rejected: { code: string; detail: string; quote?: string }[]; warnings: { code: string; detail: string; field?: string; quote?: string }[]; suspicious: string[];
};
export type SourceChange = { at: string; fields: string[]; invalid: string[]; held: boolean };
export type ConditionReview = { conditionId: string; result: string; reason: string | null; reviewer: string; at: string; baseRevision: number };
export type Detail = {
  id: string; revision: number; current: PolicyRows; draft: Draft | null; source: SourceStatus;
  /** 보관된 원문. 없으면 원문을 확인할 수 없다. */
  original: Record<string, string> | null;
  reviews: ConditionReview[]; history: HistoryEntry[];
  regions: Record<string, string>; sourceChanges: SourceChange[];
  /** 가장 최근의 구조화 작업. 없으면 사람이 만든 내용이다. */
  structuring: Structuring | null;
};

export async function policyDetail(id: string): Promise<Detail | null> {
  return asRole("mypoly_editor", async (query) => {
    const [head] = await query<{ revision: string; current: PolicyRows; source_id: string }>(
      "select r.revision, mypoly.current_content(p.id) as current, p.source_id from mypoly.policies p join mypoly.policy_revisions r on r.policy_id = p.id where p.id = $1", [id]);
    if (!head) return null;
    const [draft] = await query<{ id: string; state: DraftState; draft_version: number; base_revision: string; content: PolicyRows; source_stale: boolean }>(
      "select id, state, draft_version, base_revision, content, base_source_hash is distinct from mypoly.source_hash(policy_id) as source_stale from mypoly.policy_drafts where policy_id = $1 and state in ('draft', 'submitted', 'reviewed')", [id]);
    const [record] = await query<{ raw: Record<string, string> | null }>(
      "select raw from mypoly.policy_source_records where policy_id = $1 order by last_seen_at desc limit 1", [id]);
    const source = (await sources(query)).find((s) => s.id === head.source_id)!;
    const reviews = draft ? await query<{ condition_id: string; result: string; reason: string | null; reviewer_role: string; reviewed_at: Date; base_revision: string }>(
      "select distinct on (condition_id) condition_id, result, reason, reviewer_role, reviewed_at, base_revision from mypoly.draft_condition_reviews where draft_id = $1 order by condition_id, id desc", [draft.id]) : [];
    const revision = Number(head.revision);
    const [job] = await query<{ status: string; provider: string; model: string; prompt_version: string; error_code: string | null; started_at: Date; report: Pick<Structuring, "rejected" | "warnings" | "suspicious"> | null }>(
      "select status, provider, model, prompt_version, error_code, started_at, report from mypoly.structuring_jobs where policy_id = $1 order by id desc limit 1", [id]);
    return {
      id, revision, current: head.current, source,
      draft: draft ? { id: Number(draft.id), state: draft.state, version: draft.draft_version, baseRevision: Number(draft.base_revision), content: draft.content, stale: Number(draft.base_revision) !== revision, sourceStale: draft.source_stale } : null,
      original: record?.raw ?? null,
      structuring: job ? {
        status: job.status, provider: job.provider, model: job.model, promptVersion: job.prompt_version, error: job.error_code, at: job.started_at.toISOString(),
        rejected: job.report?.rejected ?? [], warnings: job.report?.warnings ?? [], suspicious: job.report?.suspicious ?? [],
      } : null,
      reviews: reviews.map((r) => ({ conditionId: r.condition_id, result: r.result, reason: r.reason, reviewer: r.reviewer_role, at: r.reviewed_at.toISOString(), baseRevision: Number(r.base_revision) })),
      history: await history(query, id, 100),
      regions: Object.fromEntries((await query<{ code: string; name: string }>("select code, name from mypoly.regions order by code")).map((r) => [r.code, r.name])),
      sourceChanges: (await query<{ at: Date; changed_fields: string[]; invalid_conditions: string[]; held: boolean }>(
        "select at, changed_fields, invalid_conditions, held from mypoly.source_changes where policy_id = $1 order by id desc limit 5", [id]))
        .map((c) => ({ at: c.at.toISOString(), fields: c.changed_fields, invalid: c.invalid_conditions, held: c.held })),
    };
  });
}
