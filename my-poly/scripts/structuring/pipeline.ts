// 원문 한 건 → 구조화 → 자동 검증 → 검수 대기 초안 (phase-a-plan 3절). DB에는 수집 역할로만 쓴다.
// 로그와 오류에 원문을 남기지 않는다. 지금은 가상 원문과 Mock 제공자만 쓴다.
import { createHash } from "node:crypto";
import type pg from "pg";
import { assemble } from "../../src/ingestion/structuring/assemble.ts";
import { type NormalizedDocument, normalize } from "../../src/ingestion/structuring/document.ts";
import { SCHEMA_VERSION, type StructuringProvider, TransientError } from "../../src/ingestion/structuring/provider.ts";
import { FormatError, RULES_VERSION, validate, type Validated } from "../../src/ingestion/structuring/validate.ts";
import { parseRows, type PolicyRows } from "../../src/server/repositories/rows.ts";

export type Outcome =
  | { status: "drafted"; policyId: string; draftId: number }
  | { status: "duplicate" | "busy" | "exhausted" | "waiting_review"; policyId: string | null }
  | { status: "refused"; reason: "permission" | "not_mock" }
  | { status: "failed"; policyId: string | null; error: string };

const MAX_ATTEMPTS = 3;
const STALE_RUNNING_MINUTES = 10;

export type Options = { timeoutMs?: number; retryDelayMs?: number };

type Query = <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>;

async function asIngest<T>(client: pg.Client, work: (query: Query) => Promise<T>): Promise<T> {
  await client.query("begin isolation level read committed");
  try {
    await client.query("set local role mypoly_ingest");
    await client.query("set local lock_timeout = 3000");
    const result = await work(async <R>(sql: string, params?: unknown[]) => (await client.query(sql, params)).rows as R[]);
    await client.query("commit");
    return result;
  } catch (e) {
    await client.query("rollback");
    throw e;
  }
}

const can = async (query: Query, source: string, permissions: string[]) =>
  (await query<{ ok: boolean }>("select bool_and(mypoly.can($1, p)) as ok from unnest($2::text[]) p", [source, permissions]))[0]!.ok;

export const policyIdFor = (sourceId: string, externalId: string) =>
  `AI-${createHash("sha256").update(`${sourceId}\n${externalId}`).digest("hex").slice(0, 12)}`;

/** 새 정책은 보류 상태로 만들고, 원문 기록을 갱신한다. 기존 공개본의 보류·하향은 DB의 원문 변경 규칙이 한다. */
async function storeDocument(query: Query, doc: NormalizedDocument): Promise<string> {
  const [existing] = await query<{ id: string }>("select id from mypoly.policies where source_id = $1 and external_id = $2", [doc.sourceId, doc.externalId]);
  const id = existing?.id ?? policyIdFor(doc.sourceId, doc.externalId);
  if (!existing) {
    await query(`insert into mypoly.policies (id, source_id, external_id, data_origin, title, apply_period_type, source_url, collected_at, verified_at)
      values ($1, $2, $3, 'mock', $4, 'unknown', $5, $6, $6)`, [id, doc.sourceId, doc.externalId, doc.title, doc.sourceUrl, doc.collectedAt]);
    await query("insert into mypoly.policy_categories (policy_id, category_code, is_primary) values ($1, $2, true)", [id, doc.category]);
  }
  await query(`insert into mypoly.policy_source_records as r (source_id, external_id, policy_id, raw, content_hash) values ($1, $2, $3, $4, $5)
    on conflict (source_id, external_id) do update set raw = excluded.raw, content_hash = excluded.content_hash, policy_id = excluded.policy_id, last_seen_at = now()`,
  [doc.sourceId, doc.externalId, id, JSON.stringify(doc.fields), doc.hash]);
  return id;
}

/** 제공자 호출. 일시 오류는 2번, 형식 위반은 1번 다시 부른다. */
async function callProvider(provider: StructuringProvider, doc: NormalizedDocument, regions: { code: string; name: string }[], options: Options): Promise<Validated> {
  const input = {
    // 내부 ID와 출처 이름은 보내지 않는다.
    policyRef: doc.hash.slice(0, 16), referenceDate: doc.collectedAt, regionTable: regions,
    fields: [{ name: "사업명", text: doc.title }, ...Object.entries(doc.fields).map(([name, text]) => ({ name, text }))],
  };
  let transient = 0;
  let format = 0;
  for (;;) {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const limit = new Promise<never>((_done, fail) => (timer = setTimeout(() => (controller.abort(), fail(new TransientError("timeout"))), options.timeoutMs ?? 30_000)));
      return validate(await Promise.race([provider.extract(input, controller.signal), limit]), doc, regions);
    } catch (e) {
      if (e instanceof TransientError && transient++ < 2) await new Promise((r) => setTimeout(r, (options.retryDelayMs ?? 500) * transient));
      else if (e instanceof FormatError && format++ < 1) continue;
      else throw e;
    } finally {
      clearTimeout(timer);
    }
  }
}

const errorCode = (e: unknown) => e instanceof FormatError ? "format" : e instanceof TransientError ? "provider_unavailable" : (e as { code?: string }).code ?? "unexpected";

export async function structure(client: pg.Client, input: unknown, provider: StructuringProvider, options: Options = {}): Promise<Outcome> {
  const doc = normalize(input);
  const needed = ["collect", "store", "process", ...(provider.external ? ["ai_transfer"] : [])];

  // 저장하기 전에 권한과 가상 출처를 확인한다. 하나라도 없으면 아무것도 남기지 않는다.
  const refusal = await asIngest(client, async (query) => {
    const [kind] = await query<{ data_kind: string }>("select data_kind from mypoly.environment");
    if (kind?.data_kind !== "mock") return "not_mock" as const;
    return (await can(query, doc.sourceId, needed)) ? null : ("permission" as const);
  });
  if (refusal) return { status: "refused", reason: refusal };

  const unit = [doc.sourceId, doc.externalId, doc.hash, provider.id, provider.model, provider.promptVersion, SCHEMA_VERSION, RULES_VERSION];
  const where = "source_id = $1 and external_id = $2 and source_hash = $3 and provider = $4 and model = $5 and prompt_version = $6 and schema_version = $7 and rules_version = $8";

  // 작업을 잡는다. 여기서 커밋하므로 중간에 멈춰도 "running"으로 남아 이어서 할 수 있다.
  const claim = await asIngest(client, async (query): Promise<{ id: string } | Outcome> => {
    const added = await query<{ id: string }>(`insert into mypoly.structuring_jobs
      (source_id, external_id, source_hash, provider, model, prompt_version, schema_version, rules_version, status)
      values ($1, $2, $3, $4, $5, $6, $7, $8, 'running') on conflict do nothing returning id`, unit);
    if (added[0]) return added[0];
    const [job] = await query<{ id: string; status: string; attempts: number; policy_id: string | null; stale: boolean }>(
      `select id, status, attempts, policy_id, started_at < now() - interval '${STALE_RUNNING_MINUTES} minutes' as stale from mypoly.structuring_jobs where ${where} for update`, unit);
    if (job!.status === "drafted") return { status: "duplicate", policyId: job!.policy_id };
    if (job!.status === "running" && !job!.stale) return { status: "busy", policyId: job!.policy_id };
    if (job!.status === "failed" && job!.attempts >= MAX_ATTEMPTS) return { status: "exhausted", policyId: job!.policy_id };
    await query("update mypoly.structuring_jobs set status = 'running', attempts = attempts + 1, error_code = null, started_at = now(), finished_at = null where id = $1", [job!.id]);
    return { id: job!.id };
  });
  if ("status" in claim) return claim;

  const finish = (status: string, extra: { policyId?: string | null; error?: string; draftId?: number; report?: unknown } = {}) => asIngest(client, (query) =>
    query(`update mypoly.structuring_jobs set status = $2, policy_id = coalesce($3, policy_id), error_code = $4, draft_id = $5, report = $6, finished_at = now() where id = $1`,
      [claim.id, status, extra.policyId ?? null, extra.error ?? null, extra.draftId ?? null, extra.report ? JSON.stringify(extra.report) : null]));

  let policyId: string | null = null;
  try {
    const stored = await asIngest(client, async (query) => {
      const id = await storeDocument(query, doc);
      await query("update mypoly.structuring_jobs set policy_id = $2 where id = $1", [claim.id, id]);
      return { id, regions: await query<{ code: string; name: string }>("select code, name from mypoly.regions order by code") };
    });
    policyId = stored.id;
    // 전송 직전에 권한을 다시 확인한다 (V-38).
    if (!(await asIngest(client, (query) => can(query, doc.sourceId, needed)))) {
      await finish("failed", { policyId, error: "permission" });
      return { status: "failed", policyId, error: "permission" };
    }
    const result = await callProvider(provider, doc, stored.regions, options);
    const report = { rejected: result.rejected, warnings: result.warnings, suspicious: result.suspicious };

    const draftId = await asIngest(client, async (query) => {
      const [head] = await query<{ revision: string; content: PolicyRows; hash: string }>(
        "select mypoly.lock_policy($1) as revision, mypoly.current_content($1) as content, mypoly.source_hash($1) as hash", [stored.id]);
      if (head!.hash !== doc.hash) throw Object.assign(new Error("source changed"), { code: "source_changed" });
      const content = assemble(doc, result, head!.content);
      const checked = parseRows(content);
      if (!checked.success) throw new FormatError("초안이 표준 스키마를 통과하지 못함");
      return Number((await query<{ id: string }>("select mypoly.create_candidate_draft($1, $2, $3) as id", [stored.id, head!.revision, JSON.stringify(content)]))[0]!.id);
    });
    await finish("drafted", { policyId, draftId, report });
    return { status: "drafted", policyId, draftId };
  } catch (e) {
    const code = errorCode(e);
    // 사람이 검수 중이면 덮지 않고 기다린다. 나중에 다시 실행하면 이어서 한다.
    if (code === "MP423" || code === "23505") {
      await finish("waiting_review", { policyId });
      return { status: "waiting_review", policyId };
    }
    await finish("failed", { policyId, error: code });
    return { status: "failed", policyId, error: code };
  }
}
