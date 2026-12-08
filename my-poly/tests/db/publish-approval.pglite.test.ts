// KI-58 / RAC-09: 게시 승인 강제. PGlite와 로컬 Supabase에서 같은 시험을 실행한다. 동시 실행은 concurrency.supabase.test.ts.
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { draftContent, NEW_POLICY, setupApproval } from "./approval-fixture.ts";
import { attempt, count, freshDb, rows } from "./pglite.ts";

let db: PGlite;
beforeEach(async () => {
  db = await freshDb({ seed: true });
  await setupApproval(db);
}, 60_000);
afterEach(() => db.close());

/** 역할을 바꿔 한 트랜잭션에서 실행하고 커밋한다. 거절되면 SQLSTATE를 돌려준다. */
async function as<T = unknown>(role: string, sql: string, params: unknown[] = []): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    return (await tx.query<{ v: T }>(sql, params)).rows[0]?.v as T;
  });
}
const code = (work: Promise<unknown>) => work.then(() => "ok", (e: { code?: string; message: string }) => e.code ?? e.message);
const revision = async (id: string) => Number((await rows<{ r: string }>(db, `select revision as r from mypoly.policy_revisions where policy_id = '${id}'`))[0]!.r);
const state = async (id: string) => (await rows<{ s: string }>(db, `select publish_state as s from mypoly.policies where id = '${id}'`))[0]!.s;
const publicTitle = async (id: string) => (await rows<{ t: string }>(db, `select title as t from mypoly.published_policies where id = '${id}'`))[0]?.t ?? null;

const create = async (id: string, title: string) =>
  Number(await as("mypoly_editor", "select mypoly.create_draft($1, $2, $3, 'editor-test') as v", [id, await revision(id), JSON.stringify(await draftContent(db, id, title))]));
const submit = (draft: number, version = 1) => as("mypoly_editor", "select mypoly.submit_draft($1, $2) as v", [draft, version]);
const unconfirmed = async (draft: number) => Number((await rows<{ n: number }>(db, `select count(*)::int as n from mypoly.policy_drafts d, jsonb_array_elements(d.content -> 'conditions') c
  where d.id = ${draft} and c ->> 'node_type' = 'condition' and (c ->> 'verification_level')::int < 4`))[0]!.n);
const review = async (draft: number, version = 1) =>
  as("mypoly_reviewer", "select mypoly.review_draft($1, $2, true, $3, false, null, 'reviewer-test') as v", [draft, version, await unconfirmed(draft)]);
const apply = (draft: number, version: number, rev: number, role = "mypoly_publisher") =>
  as(role, "select mypoly.apply_draft($1, $2, $3, 'publisher-test') as v", [draft, version, rev]);
async function reviewed(id: string, title: string) {
  const draft = await create(id, title);
  await submit(draft);
  await review(draft);
  return draft;
}

describe("직접 게시와 직접 수정 차단", () => {
  const forbidden: [string, string][] = [
    ["RAC-09-3 보류 정책을 게시로", `update mypoly.policies set publish_state = 'published' where id = '${NEW_POLICY}'`],
    ["RAC-09-3 게시 상태로 새로 넣기", `insert into mypoly.policies (id, source_id, external_id, data_origin, title, apply_period_type, source_url, collected_at, verified_at, publish_state)
      values ('X9', 'MOCK-A', 'X9', 'mock', '[가상]', 'always', 'https://example.invalid/x', '2026-12-08', '2026-12-08', 'published')`],
    ["공개 중 정책의 내용 수정", "update mypoly.policies set title = '[가상] 몰래 수정' where id = 'M02'"],
    ["보류로 바꾸며 내용 수정", "update mypoly.policies set title = '[가상] 몰래 수정', publish_state = 'held' where id = 'M02'"],
    ["공개 중 조건 수정", "update mypoly.policy_conditions set original_text = '몰래' where policy_id = 'M02'"],
    ["공개 중 조건 삭제", "delete from mypoly.policy_conditions where policy_id = 'M02'"],
    ["공개 중 근거 수정", "update mypoly.condition_evidence set quote = '몰래' where policy_id = 'M02'"],
    ["공개 중 분야 수정", "delete from mypoly.policy_categories where policy_id = 'M02'"],
    ["공개 중 정책 삭제", "delete from mypoly.policies where id = 'M02'"],
  ];
  test.each(forbidden)("일반 쓰기 역할: %s 거절", async (_name, sql) => {
    expect((await attempt(db, sql, "mypoly_ingest"))?.code).toBe("MP403");
  });

  test("어느 검수 역할도 공개 테이블·초안 테이블을 직접 쓰지 못한다", async () => {
    for (const role of ["mypoly_editor", "mypoly_reviewer", "mypoly_publisher"]) {
      for (const sql of ["update mypoly.policies set publish_state = 'published'", "update mypoly.policy_drafts set state = 'reviewed'",
        "update mypoly.source_permissions set status = 'allowed'", "insert into mypoly.publish_events (policy_id, from_state, to_state, login) values ('a','b','c','d')"]) {
        expect((await attempt(db, sql, role))?.code, `${role}: ${sql}`).toBe("42501");
      }
    }
  });

  test("함수는 맡은 역할만 실행한다", async () => {
    const draft = await create("M02", "[가상] 수정안");
    await submit(draft);
    const rev = await revision("M02");
    expect(await code(as("mypoly_editor", "select mypoly.review_draft($1, 1, true, 0, false, null, 'x') as v", [draft]))).toBe("42501");
    for (const role of ["mypoly_editor", "mypoly_reviewer", "mypoly_ingest", "mypoly_reader"]) {
      expect(await code(apply(draft, 1, rev, role)), role).toBe("42501");
    }
  });
});

describe("초안 → 검수 → 게시 승인", () => {
  test("RAC-09-4 승인 전에는 기존 공개본이 보이고, 승인하면 한 번에 바뀐다", async () => {
    const before = await publicTitle("M02");
    const draft = await create("M02", "[가상] 수정안");
    expect(await publicTitle("M02")).toBe(before);
    await submit(draft);
    await review(draft);
    // RAC-09-2: 검수 완료는 게시가 아니다.
    expect(await publicTitle("M02")).toBe(before);
    await apply(draft, 1, await revision("M02"));
    expect(await publicTitle("M02")).toBe("[가상] 수정안");
    expect(await count(db, `mypoly.policy_drafts where id = ${draft} and state = 'approved' and approved_by = 'publisher-test'`)).toBe(1);
  });

  test("RAC-09-1 최초 공개도 승인해야 보이고 기록이 남는다", async () => {
    expect(await publicTitle(NEW_POLICY)).toBeNull();
    const draft = await reviewed(NEW_POLICY, "[가상] 첫 공개");
    await apply(draft, 1, await revision(NEW_POLICY));
    expect(await publicTitle(NEW_POLICY)).toBe("[가상] 첫 공개");
    expect(await rows(db, `select from_state, to_state, actor_role, draft_id::int from mypoly.publish_events where policy_id = '${NEW_POLICY}'`))
      .toEqual([{ from_state: "held", to_state: "published", actor_role: "publisher-test", draft_id: draft }]);
  });

  test("검수되지 않은 초안은 게시할 수 없다", async () => {
    const draft = await create(NEW_POLICY, "[가상] 미검수");
    expect(await code(apply(draft, 1, await revision(NEW_POLICY)))).toBe("MP422");
    await submit(draft);
    expect(await code(apply(draft, 1, await revision(NEW_POLICY)))).toBe("MP422");
    expect(await publicTitle(NEW_POLICY)).toBeNull();
  });

  test("승인 대상과 다른 초안 버전·공개본 번호는 거절한다", async () => {
    const draft = await reviewed("M02", "[가상] 수정안");
    const rev = await revision("M02");
    expect(await code(apply(draft, 2, rev))).toBe("MP409");
    expect(await code(apply(draft, 1, rev - 1))).toBe("MP409");
    // 검수 뒤 공개본이 바뀌면 낡은 초안이다.
    await db.exec("update mypoly.policies set review_reason = null where id = 'M02'");
    expect(await code(apply(draft, 1, rev))).toBe("MP409");
    expect(await code(apply(draft, 1, await revision("M02")))).toBe("MP409");
  });

  test("RAC-03-3 검수 뒤 초안을 고치면 검수가 풀려 다시 검수해야 한다", async () => {
    const draft = await reviewed("M02", "[가상] 수정안");
    const content = JSON.stringify(await draftContent(db, "M02", "[가상] 다시 고침"));
    expect(Number(await as("mypoly_editor", "select mypoly.save_draft($1, 1, $2, 'editor-test') as v", [draft, content]))).toBe(2);
    const rev = await revision("M02");
    expect(await code(apply(draft, 1, rev))).toBe("MP409");
    expect(await code(apply(draft, 2, rev))).toBe("MP422");
    await submit(draft, 2);
    await review(draft, 2);
    await apply(draft, 2, rev);
    expect(await publicTitle("M02")).toBe("[가상] 다시 고침");
    // 끝난 승인은 다시 쓸 수 없다.
    expect(await code(apply(draft, 2, await revision("M02")))).toBe("MP422");
  });

  test.each(["collect", "store", "process", "publish"])("RAC-03-2 %s 권한이 철회된 출처는 게시할 수 없다", async (permission) => {
    const draft = await reviewed(NEW_POLICY, "[가상] 첫 공개");
    await db.exec(`update mypoly.source_permissions set status = 'forbidden' where source_id = 'MOCK-A' and permission = '${permission}'`);
    expect(await code(apply(draft, 1, await revision(NEW_POLICY)))).toBe("MP403");
    expect(await state(NEW_POLICY)).toBe("held");
  });

  test("RAC-04-3 초안에 complete와 낮은 수준을 써 넣어도 확정으로 게시되지 않는다", async () => {
    const content = await draftContent(db, "M02", "[가상] 확정 시도");
    content.policy.eligibility_completeness = "complete";
    content.policy.review_status = "done";
    content.conditions.find((c) => c.node_type === "condition")!.verification_level = 3;
    const draft = Number(await as("mypoly_editor", "select mypoly.create_draft('M02', $1, $2, 'editor-test') as v", [await revision("M02"), JSON.stringify(content)]));
    await submit(draft);
    await review(draft);
    await apply(draft, 1, await revision("M02"));
    // 편집자가 적은 수준과 완전성은 버려진다. L4 아닌 조건이 있는 정책은 확정이 아니다.
    expect(await count(db, "mypoly.policies p where p.id = 'M02' and p.eligibility_completeness = 'complete' and exists (select 1 from mypoly.policy_conditions c where c.policy_id = p.id and c.node_type = 'condition' and c.verification_level < 4)")).toBe(0);
  });

  test("다른 정책의 행을 담은 초안은 거절한다", async () => {
    const content = await draftContent(db, "M02", "[가상] 바꿔치기");
    content.conditions[0]!.policy_id = "B01";
    const draft = Number(await as("mypoly_editor", "select mypoly.create_draft('M02', $1, $2, 'editor-test') as v", [await revision("M02"), JSON.stringify(content)]));
    await submit(draft);
    await review(draft);
    expect(await code(apply(draft, 1, await revision("M02")))).toBe("MP422");
  });
});

describe("공개 보류·중단", () => {
  const stop = (id: string, to: string, reason: string) => as("mypoly_publisher", "select mypoly.stop_publication($1, $2, $3, 'publisher-test') as v", [id, to, reason]);

  test("RAC-09-5 중단은 초안과 관계없이 즉시 되고, 다시 공개하려면 새 초안·검수·승인이 필요하다", async () => {
    const stale = await reviewed("M02", "[가상] 수정안");
    await stop("M02", "withdrawn", "[가상] 금액 오류");
    expect(await publicTitle("M02")).toBeNull();
    expect(await code(apply(stale, 1, await revision("M02")))).toBe("MP409");
    // 보류로 되돌려 요건을 낮출 수 없다.
    await stop("M02", "held", "");
    expect(await state("M02")).toBe("withdrawn");
    expect((await attempt(db, "update mypoly.policies set publish_state = 'held' where id = 'M02'", "mypoly_ingest"))?.code).toBe("MP403");
    await db.exec(`update mypoly.policy_drafts set state = 'discarded' where id = ${stale}`);
    await apply(await reviewed("M02", "[가상] 바로잡음"), 1, await revision("M02"));
    expect(await publicTitle("M02")).toBe("[가상] 바로잡음");
    expect(await rows(db, "select to_state, reason from mypoly.publish_events where policy_id = 'M02' order by id"))
      .toEqual([{ to_state: "withdrawn", reason: "[가상] 금액 오류" }, { to_state: "published", reason: null }]);
  });

  test("중단에는 사유가 필요하고, 권한을 잃은 뒤에도 할 수 있다", async () => {
    expect(await code(stop("M02", "withdrawn", " "))).toBe("MP422");
    await db.exec("update mypoly.source_permissions set status = 'forbidden' where permission = 'store'");
    await stop("M02", "withdrawn", "[가상] 권한 철회");
    expect(await state("M02")).toBe("withdrawn");
  });

  test("일반 쓰기 역할의 보류는 허용하고 기록한다", async () => {
    await as("mypoly_ingest", "update mypoly.policies set publish_state = 'held' where id = 'M02'");
    expect(await count(db, "mypoly.publish_events where policy_id = 'M02' and to_state = 'held'")).toBe(1);
  });

  test("RAC-06-2 철회 삭제 후 초안과 사유 글이 남지 않는다", async () => {
    await create("M02", "[가상] 초안 원문");
    await stop("M02", "withdrawn", "[가상] 사유 글");
    await db.exec(`update mypoly.source_permissions set status = 'forbidden' where source_id = 'MOCK-A';
      insert into mypoly.deletion_requests (source_id, scope, due_basis, due_on, requested_by_role, approved_by_role, approved_on)
      values ('MOCK-A', 'all', 'immediate', current_date, 'rights-test', 'approver-test', current_date);
      select mypoly.execute_deletion(max(id)) from mypoly.deletion_requests;`);
    expect(await count(db, "mypoly.policy_drafts")).toBe(0);
    expect(await count(db, "mypoly.publish_events where policy_id = 'M02' and reason is not null")).toBe(0);
    expect(await count(db, "mypoly.publish_events where policy_id = 'M02'")).toBe(1);
  });
});
