// RAC-04·06: 조건별 검수, 검증 수준 강제, 이력. PGlite와 로컬 Supabase에서 실행한다.
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, expect, test } from "vitest";
import { draftContent, setupApproval } from "./approval-fixture.ts";
import { attempt, count, freshDb, rows } from "./pglite.ts";

let db: PGlite;
let draft: number;
let target: string;
const POLICY = "M02";

async function as<T = unknown>(role: string, sql: string, params: unknown[] = []): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    return (await tx.query<{ v: T }>(sql, params)).rows[0]?.v as T;
  });
}
const code = (work: Promise<unknown>) => work.then(() => "ok", (e: { code?: string; message: string }) => e.code ?? e.message);
const revision = async () => Number((await rows<{ r: string }>(db, `select revision as r from mypoly.policy_revisions where policy_id = '${POLICY}'`))[0]!.r);
type Condition = { condition_id: string; node_id: string; node_type: string; verification_level: number; meaning_confirmed: boolean; anomaly: string; value: unknown; original_text: string | null };
type Content = { policy: Record<string, unknown>; categories: unknown[]; conditions: Condition[]; evidence: { node_id: string; quote: string }[] };
const content = async () => (await rows<{ content: Content }>(db, `select content from mypoly.policy_drafts where id = ${draft}`))[0]!.content;
const condition = async (id = target) => (await content()).conditions.find((c) => c.condition_id === id)!;
const version = async () => (await rows<{ v: number }>(db, `select draft_version as v from mypoly.policy_drafts where id = ${draft}`))[0]!.v;
const save = async (next: Content) => as("mypoly_editor", "select mypoly.save_draft($1, $2, $3, 'editor-test') as v", [draft, await version(), JSON.stringify(next)]);
const reviewCondition = async (result: string, confirmed = true, reason: string | null = null) =>
  as("mypoly_reviewer", "select mypoly.review_condition($1, $2, $3, $4, $5, $6, 'reviewer-test') as v", [draft, await version(), target, result, confirmed, reason]);
const unconfirmed = async () => (await content()).conditions.filter((c) => c.node_type === "condition" && c.verification_level < 4).length;
const complete = async (n: number, all = false) =>
  as("mypoly_reviewer", "select mypoly.review_draft($1, $2, true, $3, $4, null, 'reviewer-test') as v", [draft, await version(), n, all]);

beforeEach(async () => {
  db = await freshDb({ seed: true });
  await setupApproval(db);
  draft = Number(await as("mypoly_editor", "select mypoly.create_draft($1, $2, $3, 'editor-test') as v", [POLICY, await revision(), JSON.stringify(await draftContent(db, POLICY, "[가상] 검수 대상"))]));
  target = (await content()).conditions.find((c) => c.node_type === "condition" && (c.value !== null))!.condition_id;
}, 60_000);
afterEach(() => db.close());

test("RAC-04-2 편집자가 값을 고치고 L4를 써 넣어도 L4가 되지 않는다", async () => {
  const next = await content();
  const c = next.conditions.find((x) => x.condition_id === target)!;
  c.original_text = "[가상] 고친 원문";
  c.verification_level = 4;
  c.meaning_confirmed = true;
  await save(next);
  expect(await condition()).toMatchObject({ verification_level: 2, meaning_confirmed: false });
});

test("바꾸지 않은 조건은 공개본의 수준을 유지하고, 수준만 올려 쓴 값은 버린다", async () => {
  const before = (await condition()).verification_level;
  const next = await content();
  next.conditions.find((x) => x.condition_id === target)!.verification_level = before === 4 ? 0 : 4;
  await save(next);
  expect((await condition()).verification_level).toBe(before);
});

test("RAC-04-1 원문 대조 확인과 근거 없이는 승인할 수 없다", async () => {
  expect(await code(reviewCondition("approved", false))).toBe("MP422");
  const next = await content();
  const c = next.conditions.find((x) => x.condition_id === target)!;
  Object.assign(c, { constraint_state: "text_only" });
  next.evidence = next.evidence.filter((e) => e.node_id !== c.node_id);
  await save(next);
  expect(await code(reviewCondition("approved"))).toBe("MP422");
  expect(await count(db, `mypoly.draft_condition_reviews where draft_id = ${draft}`)).toBe(0);
});

test("승인은 L4, 내용을 고치면 다시 풀리고, 되돌리면 같은 내용의 승인이 다시 적용된다", async () => {
  await reviewCondition("approved");
  expect(await condition()).toMatchObject({ verification_level: 4, meaning_confirmed: true });
  const approved = await content();
  const edited = structuredClone(approved);
  edited.evidence.find((e) => e.node_id === edited.conditions.find((x) => x.condition_id === target)!.node_id)!.quote = "[가상] 다른 근거";
  await save(edited);
  expect((await condition()).verification_level).toBeLessThan(4);
  await save(approved);
  expect((await condition()).verification_level).toBe(4);
});

test.each([["needs_check", 3], ["no_evidence", 2], ["rejected", 2]] as const)("%s 는 사유가 필요하고 L4가 아니다", async (result, most) => {
  expect(await code(reviewCondition(result, false, " "))).toBe("23514");
  await reviewCondition(result, false, "[가상] 사유");
  expect((await condition()).verification_level).toBeLessThanOrEqual(most);
  expect((await condition()).anomaly === "conflict").toBe(result === "rejected");
});

test("낡은 버전의 조건 검수는 거절한다", async () => {
  await reviewCondition("approved");
  expect(await code(as("mypoly_reviewer", "select mypoly.review_condition($1, 1, $2, 'approved', true, null, 'x') as v", [draft, target]))).toBe("MP409");
});

test("RAC-05-3 전체 검수는 확인하지 않은 조건 수를 알아야 하고, 남아 있으면 complete가 안 된다", async () => {
  await as("mypoly_editor", "select mypoly.submit_draft($1, 1) as v", [draft]);
  const n = await unconfirmed();
  expect(await code(complete(n + 1))).toBe("MP409");
  if (n > 0) expect(await code(complete(n, true))).toBe("MP422");
  await complete(n);
  expect((await content()).policy).toMatchObject({ review_status: "done", reviewer_role_id: "reviewer-test" });
  // 검수 완료 뒤 조건을 다시 보면 완료가 풀린다.
  await reviewCondition("needs_check", false, "[가상] 다시 확인");
  expect(await count(db, `mypoly.policy_drafts where id = ${draft} and state = 'submitted' and reviewed_version is null`)).toBe(1);
});

test("RAC-06-1 이력은 남고 어느 역할도 고치거나 지우지 못한다", async () => {
  await reviewCondition("approved");
  await as("mypoly_editor", "select mypoly.submit_draft($1, $2) as v", [draft, await version()]);
  await complete(await unconfirmed());
  expect((await rows<{ event: string; actor_role: string | null }>(db, `select event, actor_role from mypoly.draft_events where draft_id = ${draft} order by id`)).map((r) => r.event))
    .toEqual(["created", "condition_reviewed", "submitted", "reviewed"]);
  for (const role of ["mypoly_editor", "mypoly_reviewer", "mypoly_publisher", "mypoly_ingest"]) {
    for (const table of ["draft_events", "draft_condition_reviews", "publish_events"]) {
      expect((await attempt(db, `delete from mypoly.${table}`, role))?.code, `${role} ${table}`).toBe("42501");
    }
  }
});

test("RAC-06-2 초안을 가진 정책을 삭제하면 검수 기록과 초안 이력도 지워진다", async () => {
  await reviewCondition("approved");
  await db.exec(`delete from mypoly.policies where id = '${POLICY}'`);
  expect(await count(db, "mypoly.draft_events")).toBe(0);
  expect(await count(db, "mypoly.draft_condition_reviews")).toBe(0);
});
