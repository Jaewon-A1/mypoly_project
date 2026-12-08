// SAC-02·08~11: 원문 → Mock 구조화 → 검수 대기 초안 → 관리자 검수 → 게시 승인 → 사용자 매칭 (가상, 실제 PostgreSQL).
import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { CHECKLIST } from "../../admin/checklist.ts";
import { execute } from "../../admin/server/actions.ts";
import { policyDetail } from "../../admin/server/repository.ts";
import { readerUrl } from "../../scripts/db/local.ts";
import { reviewerUrl } from "../../scripts/db/review.ts";
import { PIPELINE_LOGIN, pipelineUrl } from "../../scripts/structuring/account.ts";
import { policyIdFor, structure } from "../../scripts/structuring/pipeline.ts";
import { match } from "../../src/domain/match.ts";
import { profileSchema } from "../../src/domain/model/profile.ts";
import { regionDirectory } from "../../src/domain/region.ts";
import { mockProvider } from "../../src/ingestion/structuring/mock.ts";
import { type StructuringProvider, TransientError } from "../../src/ingestion/structuring/provider.ts";
import { createDbRepository } from "../../src/server/repositories/db.ts";
import { createPgStore, createPool } from "../../src/server/repositories/pg.ts";
import { MOCK_MEDIAN_INCOME } from "../../data/mock/medianIncome.ts";
import { MOCK_REGIONS } from "../../data/mock/regions.ts";
import { type Clone, cloneDatabase } from "./clone.ts";

const sample = () => JSON.parse(readFileSync(new URL("../../data/mock/documents/sample.json", import.meta.url), "utf8")) as { externalId: string; fields: Record<string, string> };
const doc = (externalId: string, patch: Record<string, string> = {}) => ({ ...sample(), externalId, fields: { ...sample().fields, ...patch } });
const fast = { timeoutMs: 2000, retryDelayMs: 1 };

let db: Clone;
let owner: pg.Client;
let pipe: pg.Client;
let readUrl: string;
const pools: pg.Pool[] = [];

beforeAll(async () => {
  db = await cloneDatabase("mypoly_pipeline_check");
  owner = await db.connect();
  pipe = new pg.Client({ connectionString: await pipelineUrl(db.url(), "pipeline-test-only") });
  await pipe.connect();
  process.env.REVIEW_DATABASE_URL = await reviewerUrl(db.url());
  const url = new URL(await readerUrl());
  url.pathname = "/mypoly_pipeline_check";
  readUrl = url.href;
});
afterAll(async () => {
  await (globalThis as { mypolyReviewPool?: pg.Pool }).mypolyReviewPool?.end();
  await Promise.all(pools.map((p) => p.end()));
  await pipe.end();
  await db.close();
});

const one = async (sql: string, params: unknown[] = []) => (await owner.query(sql, params)).rows[0] as Record<string, never>;
const count = async (from: string, params: unknown[] = []) => Number((await one(`select count(*) as n from ${from}`, params)).n);
const publicPolicies = async () => {
  const pool = createPool(readUrl);
  pools.push(pool);
  return (await createDbRepository(createPgStore(pool), "mock").load()).policies;
};
const detail = async (id: string) => (await policyDetail(id))!;
const ref = async (id: string) => {
  const d = (await detail(id)).draft!;
  return { draftId: d.id, version: d.version };
};
const checklist = Object.fromEntries(Object.keys(CHECKLIST).map((k) => [k, true]));
async function publish(id: string) {
  const unconfirmed = (await detail(id)).draft!.content.conditions.filter((c) => c.node_type === "condition" && c.verification_level! < 4).length;
  expect(await execute({ type: "completeReview", ...(await ref(id)), unconfirmed, complete: false, confirm: true, checklist })).toEqual({ status: 200 });
  expect(await execute({ type: "approve", ...(await ref(id)), revision: (await detail(id)).revision, confirm: true })).toEqual({ status: 200 });
}

describe("권한과 격리", () => {
  test("SAC-02 권한이 없으면 아무것도 저장하지 않고, 외부 제공자는 ai_transfer 없이 부르지 않는다", async () => {
    let called = 0;
    const external: StructuringProvider = { ...mockProvider, id: "fake-external", external: true, extract: async (i, s) => (called++, mockProvider.extract(i, s)) };
    const before = [await count("mypoly.policies"), await count("mypoly.structuring_jobs"), await count("mypoly.policy_source_records")];
    expect(await structure(pipe, doc("NOAI"), external, fast)).toEqual({ status: "refused", reason: "permission" });
    for (const permission of ["collect", "store", "process"]) {
      await owner.query("update mypoly.source_permissions set status = 'forbidden' where source_id = 'MOCK-A' and permission = $1", [permission]);
      expect(await structure(pipe, doc("NOPERM"), mockProvider, fast), permission).toEqual({ status: "refused", reason: "permission" });
      await owner.query("update mypoly.source_permissions set status = 'allowed' where source_id = 'MOCK-A' and permission = $1", [permission]);
    }
    expect(called).toBe(0);
    expect([await count("mypoly.policies"), await count("mypoly.structuring_jobs"), await count("mypoly.policy_source_records")]).toEqual(before);
  });

  test("SAC-08 구조화 계정은 역할 없이는 아무것도 못 하고, 수집 역할로도 승인·게시할 수 없다", async () => {
    await expect(pipe.query("select * from mypoly.policies")).rejects.toMatchObject({ code: "42501" });
    for (const role of ["mypoly_reviewer", "mypoly_publisher", "mypoly_editor", "postgres"]) {
      await expect(pipe.query(`set role ${role}`), role).rejects.toMatchObject({ code: "42501" });
    }
    await pipe.query("set role mypoly_ingest");
    for (const sql of [
      "select mypoly.apply_draft(1, 1, 0, 'x')", "select mypoly.review_condition(1, 1, 'x', 'approved', true, null, 'x')",
      "select mypoly.review_draft(1, 1, true, 0, false, null, 'x')",
    ]) await expect(pipe.query(sql), sql).rejects.toMatchObject({ code: "42501" });
    // 보류 정책 하나를 두고, 직접 게시를 시도한다.
    await owner.query("update mypoly.policies set publish_state = 'held' where id = 'M02'");
    await expect(pipe.query("update mypoly.policies set publish_state = 'published' where id = 'M02'")).rejects.toMatchObject({ code: "MP403" });
    await owner.query("update mypoly.policies set publish_state = 'published' where id = 'M02'");
    await pipe.query("reset role");
    expect((await one("select rolsuper, rolbypassrls from pg_roles where rolname = $1", [PIPELINE_LOGIN]))).toEqual({ rolsuper: false, rolbypassrls: false });
  });
});

describe("SAC-11 처음부터 끝까지", () => {
  const id = policyIdFor("MOCK-A", "DOC-ANYANG-001");

  test("원문 → 검수 대기 초안: 공개되지 않고 L4·확정이 없다", async () => {
    const outcome = await structure(pipe, sample(), mockProvider, fast);
    expect(outcome).toMatchObject({ status: "drafted", policyId: id });
    const draft = (await detail(id)).draft!;
    expect(draft.state).toBe("submitted");
    const leaves = draft.content.conditions.filter((c) => c.node_type === "condition");
    expect(leaves.every((c) => c.verification_level! <= 3 && !c.meaning_confirmed && c.structured_by === "ai")).toBe(true);
    expect(leaves.some((c) => c.verification_level === 3)).toBe(true);
    expect(draft.content.policy.eligibility_completeness).not.toBe("complete");
    // SAC-05: 뽑지 못한 예외·중복 문장이 확인 필요 조건으로 남는다.
    expect(leaves.some((c) => c.constraint_state === "text_only" && c.original_text!.includes("마지막 학기"))).toBe(true);
    expect((await publicPolicies()).some((p) => p.id === id)).toBe(false);
    expect(await count("mypoly.draft_events where draft_id = $1 and actor_role = 'structuring'", [draft.id])).toBeGreaterThan(0);
  });

  test("SAC-09 같은 문서를 다시 넣어도 늘지 않는다", async () => {
    const again = [await count("mypoly.policies"), await count("mypoly.policy_drafts"), await count("mypoly.structuring_jobs")];
    expect(await structure(pipe, sample(), mockProvider, fast)).toMatchObject({ status: "duplicate" });
    expect(await structure(pipe, doc("DOC-ANYANG-001", { "지원 내용": `  ${sample().fields["지원 내용"]}  ` }), mockProvider, fast)).toMatchObject({ status: "duplicate" });
    expect([await count("mypoly.policies"), await count("mypoly.policy_drafts"), await count("mypoly.structuring_jobs")]).toEqual(again);
  });

  test("관리자 검수 → 게시 승인 → 사용자 매칭에 반영", async () => {
    const age = (await detail(id)).draft!.content.conditions.find((c) => c.kind === "age")!;
    expect(await execute({ type: "reviewCondition", ...(await ref(id)), conditionId: age.condition_id!, result: "approved", sourceConfirmed: true, reason: "" })).toEqual({ status: 200 });
    // 다른 후보의 L3는 승인 뒤에도 그대로이며 L4가 되지 않는다.
    expect((await detail(id)).draft!.content.conditions.filter((c) => c.verification_level === 4)).toHaveLength(1);
    await publish(id);
    const policies = await publicPolicies();
    const published = policies.find((p) => p.id === id)!;
    expect(published.eligibility.completeness).toBe("partial");
    const profile = (years: number) => profileSchema.parse({ age: { status: "confirmed", origin: "form", value: years }, interests: ["jobs"] });
    const context = { regions: regionDirectory(MOCK_REGIONS), medianIncome: MOCK_MEDIAN_INCOME, now: { date: "2027-01-10", time: "10:00" } };
    const evaluate = (a: number) => {
      const result = match(profile(a), [published], context);
      return [...Object.values(result.groups).flat(), ...result.otherRegion, ...Object.values(result.excluded).flat()][0]!;
    };
    // 승인한 연령 조건(L4)만 판정에 쓰고, 나머지는 확인 필요다. A 분류가 아니다.
    expect(evaluate(25).verdict).toBe("needs_check");
    expect(evaluate(45).verdict).toBe("ineligible");
    expect(evaluate(25).group).not.toBe("A");
  });

  test("SAC-10 원문이 바뀌면 공개본은 보류되고, 새 후보는 만들되 승인 전에는 공개되지 않는다", async () => {
    const changed = doc("DOC-ANYANG-001", { "신청 자격": "[가상] 안양시에 거주하는 만 19세 이상 29세 이하 청년" });
    expect(await structure(pipe, changed, mockProvider, fast)).toMatchObject({ status: "drafted" });
    expect((await one("select publish_state as s, review_status as r from mypoly.policies where id = $1", [id]))).toEqual({ s: "held", r: "needs_rereview" });
    expect((await publicPolicies()).some((p) => p.id === id)).toBe(false);
    const report = (await one("select report from mypoly.structuring_jobs where policy_id = $1 order by id desc limit 1", [id])).report as { warnings: unknown[] };
    expect(Array.isArray(report.warnings)).toBe(true);
  });

  test("SAC-10 사람이 검수 중인 초안은 덮지 않고 기다리며, 초안이 끝난 뒤 다시 실행하면 이어서 한다", async () => {
    const before = (await detail(id)).draft!;
    const newer = doc("DOC-ANYANG-001", { "지원 내용": "[가상] 면접 준비 비용 월 30만 원" });
    expect(await structure(pipe, newer, mockProvider, fast)).toMatchObject({ status: "waiting_review" });
    expect((await detail(id)).draft!.id).toBe(before.id);
    // 낡은 원문의 초안은 게시할 수 없다.
    expect(await execute({ type: "completeReview", ...(await ref(id)), unconfirmed: 0, complete: false, confirm: true, checklist })).toMatchObject({ status: 409 });
    expect(await execute({ type: "discard", ...(await ref(id)), confirm: true })).toEqual({ status: 200 });
    expect(await structure(pipe, newer, mockProvider, fast)).toMatchObject({ status: "drafted" });
  });
});

describe("실패와 중단", () => {
  const provider = (extract: StructuringProvider["extract"], id: string): StructuringProvider => ({ ...mockProvider, id, extract });

  test("SAC-03 형식이 틀린 출력은 한 번만 다시 부르고, 초안 없이 실패로 남는다", async () => {
    let calls = 0;
    const bad = provider(async () => (calls++, { nodes: "틀림", verificationLevel: 4 }), "bad-format");
    const outcome = await structure(pipe, doc("BAD"), bad, fast);
    expect(outcome).toMatchObject({ status: "failed", error: "format" });
    expect(calls).toBe(2);
    expect(await count("mypoly.policy_drafts where policy_id = $1", [policyIdFor("MOCK-A", "BAD")])).toBe(0);
    expect(await count("mypoly.published_policies where id = $1", [policyIdFor("MOCK-A", "BAD")])).toBe(0);
  });

  test("일시 오류는 두 번 다시 부르고, 시간 초과는 실패로 남으며, 3번 실패하면 더 하지 않는다", async () => {
    let calls = 0;
    const flaky = provider(async () => {
      calls++;
      throw new TransientError("가상");
    }, "flaky");
    for (let i = 0; i < 3; i++) expect(await structure(pipe, doc("FLAKY"), flaky, fast)).toMatchObject({ status: "failed", error: "provider_unavailable" });
    expect(calls).toBe(9);
    expect(await structure(pipe, doc("FLAKY"), flaky, fast)).toMatchObject({ status: "exhausted" });
    const stuck = provider(() => new Promise(() => {}), "stuck");
    expect(await structure(pipe, doc("STUCK"), stuck, { timeoutMs: 100, retryDelayMs: 1 })).toMatchObject({ status: "failed", error: "provider_unavailable" });
  });

  test("SAC-09 중단된 작업은 바로는 바쁨, 오래되면 이어서 한 번만 끝난다", async () => {
    // 작업을 잡은 뒤 프로세스가 죽은 상태를 만든다.
    await structure(pipe, doc("HALT"), provider(async () => ({}), "halt"), fast);
    await owner.query("update mypoly.structuring_jobs set status = 'running', attempts = 1, finished_at = null where external_id = 'HALT'");
    const resume = provider(mockProvider.extract, "halt");
    expect(await structure(pipe, doc("HALT"), resume, fast)).toMatchObject({ status: "busy" });
    await owner.query("update mypoly.structuring_jobs set started_at = now() - interval '1 hour' where external_id = 'HALT'");
    expect(await structure(pipe, doc("HALT"), resume, fast)).toMatchObject({ status: "drafted" });
    expect(await structure(pipe, doc("HALT"), resume, fast)).toMatchObject({ status: "duplicate" });
    expect(await count("mypoly.policy_drafts where policy_id = $1", [policyIdFor("MOCK-A", "HALT")])).toBe(1);
  });

  test("SAC-08 게시 승인 없이는 후보가 공개되지 않는다 (검수 전 승인 요청 거절)", async () => {
    const id = policyIdFor("MOCK-A", "HALT");
    expect(await execute({ type: "approve", ...(await ref(id)), revision: (await detail(id)).revision, confirm: true })).toMatchObject({ status: 422 });
    expect(await count("mypoly.published_policies where id = $1", [id])).toBe(0);
  });

  test("정책을 지우면 작업 기록의 원문 조각도 지워진다", async () => {
    const id = policyIdFor("MOCK-A", "HALT");
    expect(await count("mypoly.structuring_jobs where policy_id = $1", [id])).toBeGreaterThan(0);
    await owner.query("delete from mypoly.policies where id = $1", [id]);
    expect(await count("mypoly.structuring_jobs where policy_id = $1", [id])).toBe(0);
    expect(await count("mypoly.structuring_jobs where report::text like '%마지막 학기%' and external_id = 'HALT'")).toBe(0);
  });
});
