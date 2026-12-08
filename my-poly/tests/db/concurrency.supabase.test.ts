// KI-52: 검수 완료·조건·근거 변경의 경쟁 상태를 별도 접속과 트랜잭션으로 재현한다. `npm run test:supabase`
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { scramVerifier } from "../../scripts/db/local.ts";
import { draftContent } from "./approval-fixture.ts";
import { type Clone, cloneDatabase } from "./clone.ts";

const WRITER = "mypoly_race_writer";
const PASSWORD = "race-test-only";
let db: Clone;
let owner: pg.Client;
let policyId: string;
let nodeId: string;
let template: Record<string, string>;
let original: Record<string, unknown>;
const writers: pg.Client[] = [];

/** 검수 쓰기 역할(RLS 적용)로 접속한다. */
async function writer(): Promise<pg.Client> {
  const client = await db.connect(WRITER, PASSWORD);
  writers.push(client);
  return client;
}

beforeAll(async () => {
  db = await cloneDatabase("mypoly_race_check");
  owner = await db.connect();
  await owner.query(`drop role if exists ${WRITER}`);
  await owner.query(`create role ${WRITER} login password '${scramVerifier(PASSWORD)}'`);
  await owner.query(`grant mypoly_ingest to ${WRITER}`);
  const { rows } = await owner.query(`select c.policy_id, c.node_id from mypoly.published_conditions c
    where c.node_type = 'condition' and c.constraint_state = 'specified' order by 1, 2 limit 1`);
  [policyId, nodeId] = [rows[0].policy_id, rows[0].node_id];
  original = (await owner.query("select * from mypoly.policy_conditions where policy_id = $1 and node_id = $2", [policyId, nodeId])).rows[0];
  template = (await owner.query("select source_id, source_field, quote, source_hash from mypoly.condition_evidence where policy_id = $1 and node_id = $2 limit 1", [policyId, nodeId])).rows[0];
});
afterAll(async () => {
  await db.close();
  await db.admin(`drop role if exists ${WRITER}`);
});

// 시험마다 같은 출발점: 모든 조건 L4, 검수 완료, 아직 완전 확정 전, 근거 2개
beforeEach(async () => {
  await Promise.all(writers.splice(0).map((c) => c.end()));
  await owner.query("begin");
  await owner.query(`insert into mypoly.policy_conditions select * from jsonb_populate_record(null::mypoly.policy_conditions, $1)
    on conflict (policy_id, node_id) do nothing`, [JSON.stringify(original)]);
  // 쓰기 역할은 공개 중인 정책을 직접 고칠 수 없으므로(KI-58) 보류 상태에서 경쟁 상태를 시험한다.
  await owner.query("update mypoly.policies set eligibility_completeness = 'unknown', review_status = 'done', publish_state = 'held' where id = $1", [policyId]);
  await owner.query("delete from mypoly.policy_conditions where policy_id = $1 and node_id like 'race%'", [policyId]);
  await owner.query("update mypoly.policy_conditions set verification_level = 4, constraint_state = 'specified' where policy_id = $1 and node_id = $2", [policyId, nodeId]);
  await owner.query("update mypoly.policy_conditions set verification_level = 4 where policy_id = $1 and node_type = 'condition'", [policyId]);
  await owner.query("delete from mypoly.condition_evidence where policy_id = $1 and node_id = $2", [policyId, nodeId]);
  for (const position of [0, 9]) {
    await owner.query(`insert into mypoly.condition_evidence (policy_id, node_id, position, source_id, source_field, quote, source_hash)
      values ($1, $2, $3, $4, $5, $6, $7)`, [policyId, nodeId, position, template.source_id, template.source_field, template.quote, template.source_hash]);
  }
  await owner.query("commit");
});

type Step = (client: pg.Client) => Promise<unknown>;
const settle = (work: Promise<unknown>) => work.then(() => "ok", (e: { code?: string }) => e.code ?? "error");

/** work가 끝나거나 잠금 대기에 들어갈 때까지 기다린다. */
async function untilSettledOrBlocked(client: pg.Client, work: Promise<unknown>): Promise<void> {
  const pid = (client as unknown as { processID: number }).processID;
  let done = false;
  void work.finally(() => (done = true));
  for (let i = 0; i < 100 && !done; i++) {
    const { rows } = await owner.query("select 1 from pg_stat_activity where pid = $1 and wait_event_type = 'Lock'", [pid]);
    if (rows.length) return;
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** A가 바꾸고 검사까지 마친 상태에서 B가 바꾼 뒤, A → B 순서로 커밋한다. 겹치는 커밋과 같다. */
async function race(first: Step, second: Step, isolation = "read committed") {
  const [a, b] = [await writer(), await writer()];
  const run = async (c: pg.Client, step: Step) => {
    await step(c);
    await c.query("set constraints all immediate");
  };
  await a.query(`begin isolation level ${isolation}`);
  await b.query(`begin isolation level ${isolation}`);
  // 격리 수준이 높으면 첫 조회 때의 시점으로 읽는다. 둘 다 바꾸기 전에 시점을 잡는다.
  await a.query("select 1 from mypoly.policies limit 1");
  await b.query("select 1 from mypoly.policies limit 1");
  const aResult = await settle(run(a, first));
  const bWork = settle(run(b, second));
  await untilSettledOrBlocked(b, bWork);
  const aCommit = await settle(a.query("commit"));
  const bResult = await bWork;
  const bCommit = await settle(b.query(bResult === "ok" ? "commit" : "rollback"));
  return { a: aResult === "ok" ? aCommit : aResult, b: bResult === "ok" ? bCommit : bResult };
}

/** 지켜야 하는 두 규칙을 어긴 행의 수 */
const violations = async () => (await owner.query(`select
  (select count(*)::int from mypoly.policies p join mypoly.policy_conditions c on c.policy_id = p.id
    where p.eligibility_completeness = 'complete' and c.node_type = 'condition' and c.verification_level < 4) as below_level_4,
  (select count(*)::int from mypoly.policy_conditions c where c.constraint_state in ('specified', 'none')
    and not exists (select 1 from mypoly.condition_evidence e where e.policy_id = c.policy_id and e.node_id = c.node_id)) as no_evidence`)).rows[0];
const CLEAN = { below_level_4: 0, no_evidence: 0 };

const complete: Step = (c) => c.query("update mypoly.policies set eligibility_completeness = 'complete' where id = $1", [policyId]);
const lower: Step = (c) => c.query("update mypoly.policy_conditions set verification_level = 3 where policy_id = $1 and node_id = $2", [policyId, nodeId]);
const add: Step = (c) => c.query(`insert into mypoly.policy_conditions
  (policy_id, node_id, position, role, node_type, condition_id, kind, constraint_state, structured_by, verification_level)
  values ($1, 'race1', 99, 'required', 'condition', 'race-condition', 'other', 'text_only', 'manual', 2)`, [policyId]);
const dropEvidence = (position: "first" | "second"): Step => (c) => c.query(`delete from mypoly.condition_evidence
  where policy_id = $1 and node_id = $2 and (position = 9) = $3`, [policyId, nodeId, position === "second"]);

describe("KI-52 경쟁 상태", () => {
  const cases: [string, Step, Step][] = [
    ["검수 완료 ↔ 검증 수준 하향", complete, lower],
    ["검증 수준 하향 ↔ 검수 완료", lower, complete],
    ["검수 완료 ↔ 미검수 조건 추가", complete, add],
    ["미검수 조건 추가 ↔ 검수 완료", add, complete],
    ["근거 두 개를 두 접속이 하나씩 삭제", dropEvidence("first"), dropEvidence("second")],
  ];
  for (const isolation of ["read committed", "repeatable read"]) {
    test.each(cases)(`${isolation}: %s`, async (_name, first, second) => {
      const result = await race(first, second, isolation);
      expect(await violations()).toEqual(CLEAN);
      // 한쪽은 성공하고 다른 쪽은 제약 위반(P0001) 또는 직렬화 실패(40001)로 거절된다.
      expect(result.a).toBe("ok");
      expect(result.b).toBe(isolation === "read committed" ? "P0001" : "40001");
    });
  }
});

describe("검수 쓰기 절차 (lock_policy로 시작하고 읽었던 번호를 확인)", () => {
  const revision = async (client = owner) => Number((await client.query("select revision from mypoly.policy_revisions where policy_id = $1", [policyId])).rows[0].revision);
  /** 읽었던 번호가 그대로일 때만 바꾼다. */
  async function save(client: pg.Client, seen: number, step: Step): Promise<"saved" | "stale"> {
    await client.query("begin");
    const now = Number((await client.query("select mypoly.lock_policy($1) as r", [policyId])).rows[0].r);
    if (now !== seen) {
      await client.query("rollback");
      return "stale";
    }
    await step(client);
    await client.query("commit");
    return "saved";
  }
  const reasons = () => Array.from({ length: 8 }, (_, i): Step => (c) =>
    c.query("update mypoly.policies set review_reason = $1 where id = $2", [`가상 검수 ${i}`, policyId]));

  test("같은 내용을 본 검수 요청 8건 중 1건만 저장된다", async () => {
    const seen = await revision();
    const clients = await Promise.all(reasons().map(() => writer()));
    const results = await Promise.all(reasons().map((step, i) => save(clients[i]!, seen, step)));
    expect(results.filter((r) => r === "saved")).toHaveLength(1);
    expect(results.filter((r) => r === "stale")).toHaveLength(7);
  });

  const reviewed: [string, Step][] = [
    ["조건 추가 (L4)", (c) => c.query(`insert into mypoly.policy_conditions
      (policy_id, node_id, position, role, node_type, condition_id, kind, constraint_state, structured_by, verification_level)
      values ($1, 'race2', 98, 'required', 'condition', 'race-l4', 'other', 'text_only', 'manual', 4)`, [policyId])],
    ["조건 값 수정 (수준 유지)", (c) => c.query("update mypoly.policy_conditions set original_text = '가상 수정' where policy_id = $1 and node_id = $2", [policyId, nodeId])],
    ["조건 삭제", (c) => c.query("delete from mypoly.policy_conditions where policy_id = $1 and node_id = $2", [policyId, nodeId])],
    ["근거 변경", (c) => c.query("update mypoly.condition_evidence set quote = '가상 새 근거' where policy_id = $1 and node_id = $2 and position = 9", [policyId, nodeId])],
  ];
  test.each(reviewed)("검수 완료 전에 진행 중이던 변경(%s)이 커밋되면, 완료는 낡은 것으로 거절된다", async (_name, change) => {
    const [editor, completer] = [await writer(), await writer()];
    const seen = await revision();
    await editor.query("begin");
    await change(editor);
    const completing = save(completer, seen, complete);
    await untilSettledOrBlocked(completer, completing);
    await editor.query("commit");
    expect(await completing).toBe("stale");
    const { rows } = await owner.query("select eligibility_completeness as c from mypoly.policies where id = $1", [policyId]);
    expect(rows[0].c).toBe("unknown");
  });

  test("롤백·실패한 트랜잭션은 번호와 내용을 바꾸지 않는다", async () => {
    const client = await writer();
    const seen = await revision();
    await client.query("begin");
    await lower(client);
    await client.query("rollback");
    await client.query("begin");
    await client.query("select mypoly.lock_policy($1)", [policyId]);
    await complete(client);
    await lower(client);
    await expect(client.query("commit")).rejects.toMatchObject({ code: "P0001" });
    expect(await revision()).toBe(seen);
    expect(await violations()).toEqual(CLEAN);
  });

  test("잠금 대기는 lock_timeout으로 끝나고, 그 뒤 다시 저장할 수 있다", async () => {
    const [holder, waiter] = [await writer(), await writer()];
    const seen = await revision();
    await holder.query("begin");
    await holder.query("select mypoly.lock_policy($1)", [policyId]);
    await waiter.query("begin");
    await waiter.query("set local lock_timeout = '300ms'");
    await expect(lower(waiter)).rejects.toMatchObject({ code: "55P03" });
    await waiter.query("rollback");
    await holder.query("rollback");
    expect(await save(waiter, seen, lower)).toBe("saved");
  });

  test("두 정책을 반대 순서로 잠그면 DB가 교착을 감지해 한쪽만 취소한다", async () => {
    const other = (await owner.query("select id from mypoly.policies where id <> $1 order by id limit 1", [policyId])).rows[0].id as string;
    const [a, b] = [await writer(), await writer()];
    const lock = (c: pg.Client, id: string) => c.query("select mypoly.lock_policy($1)", [id]);
    await a.query("begin");
    await b.query("begin");
    await lock(a, policyId);
    await lock(b, other);
    const first = settle(lock(a, other));
    await untilSettledOrBlocked(a, first);
    const second = settle(lock(b, policyId));
    const results = await Promise.all([first.then(async (r) => (await a.query("rollback"), r)), second.then(async (r) => (await b.query("rollback"), r))]);
    expect(results.sort()).toEqual(["40P01", "ok"]);
  }, 30_000);

  test("쓰기 역할은 개정 번호를 직접 바꿀 수 없다", async () => {
    const client = await writer();
    for (const sql of ["update mypoly.policy_revisions set revision = 0", "delete from mypoly.policy_revisions", "insert into mypoly.policy_revisions (policy_id) values ('x')"]) {
      await expect(client.query(sql), sql).rejects.toMatchObject({ code: "42501" });
    }
  });
});

describe("KI-58 게시 승인의 동시 실행", () => {
  const PUBLISHER = "mypoly_race_publisher";
  beforeAll(async () => {
    await owner.query(`drop role if exists ${PUBLISHER}`);
    await owner.query(`create role ${PUBLISHER} login password '${scramVerifier(PASSWORD)}'`);
    await owner.query(`grant mypoly_editor, mypoly_reviewer, mypoly_publisher to ${PUBLISHER}`);
  });
  afterAll(async () => {
    await db.admin(`drop role if exists ${PUBLISHER}`);
  });

  const connectPublisher = async () => {
    const client = await db.connect(PUBLISHER, PASSWORD);
    writers.push(client);
    return client;
  };
  const state = async () => (await owner.query("select publish_state as s, title from mypoly.policies where id = $1", [policyId])).rows[0] as { s: string; title: string };
  /** 검수까지 끝난 초안을 만든다. */
  async function reviewedDraft(client: pg.Client) {
    await owner.query("update mypoly.policy_drafts set state = 'discarded' where policy_id = $1 and state in ('draft', 'submitted', 'reviewed')", [policyId]);
    const content = await draftContent(owner, policyId, "[가상] 동시 게시");
    const rev = Number((await owner.query("select mypoly.lock_policy($1) as r", [policyId])).rows[0].r);
    const draft = Number((await client.query("select mypoly.create_draft($1, $2, $3, 'editor-test') as d", [policyId, rev, JSON.stringify(content)])).rows[0].d);
    await client.query("select mypoly.submit_draft($1, 1)", [draft]);
    const n = (await owner.query(`select count(*)::int as n from mypoly.policy_drafts d, jsonb_array_elements(d.content -> 'conditions') c
      where d.id = $1 and c ->> 'node_type' = 'condition' and (c ->> 'verification_level')::int < 4`, [draft])).rows[0].n;
    await client.query("select mypoly.review_draft($1, 1, true, $2, false, null, 'reviewer-test')", [draft, n]);
    return { draft, rev, content };
  }
  const apply = (c: pg.Client, d: { draft: number; rev: number }) => c.query("select mypoly.apply_draft($1, 1, $2, 'publisher-test')", [d.draft, d.rev]);

  /** first가 트랜잭션을 연 채로 second를 보낸 뒤 first를 커밋한다. */
  async function overlap(first: Step, second: Step) {
    const [a, b] = [await connectPublisher(), await connectPublisher()];
    await a.query("begin");
    await first(a);
    const waiting = settle(second(b));
    await untilSettledOrBlocked(b, waiting);
    await a.query("commit");
    return waiting;
  }

  test("같은 초안을 두 번 동시에 승인하면 한 번만 된다", async () => {
    const d = await reviewedDraft(await connectPublisher());
    expect(await overlap((c) => apply(c, d), (c) => apply(c, d))).toBe("MP409");
    expect((await state()).s).toBe("published");
  });

  test("승인 중에 초안을 고치면 거절되고, 고친 뒤의 승인은 낡은 버전으로 거절된다", async () => {
    const editor = await connectPublisher();
    const d = await reviewedDraft(editor);
    const save: Step = (c) => c.query("select mypoly.save_draft($1, 1, $2, 'editor-test')", [d.draft, JSON.stringify(d.content)]);
    expect(await overlap((c) => apply(c, d), save)).toBe("MP422");
    await owner.query("update mypoly.policies set publish_state = 'held' where id = $1", [policyId]);
    const next = await reviewedDraft(editor);
    const saveNext: Step = (c) => c.query("select mypoly.save_draft($1, 1, $2, 'editor-test')", [next.draft, JSON.stringify(next.content)]);
    expect(await overlap(saveNext, (c) => apply(c, next))).toBe("MP409");
    expect((await state()).s).toBe("held");
  });

  test("승인과 공개 중단이 겹치면 순서와 관계없이 중단 상태로 끝난다", async () => {
    const stop: Step = (c) => c.query("select mypoly.stop_publication($1, 'withdrawn', '[가상] 오류', 'publisher-test')", [policyId]);
    const first = await reviewedDraft(await connectPublisher());
    expect(await overlap((c) => apply(c, first), stop)).toBe("ok");
    expect((await state()).s).toBe("withdrawn");
    const second = await reviewedDraft(await connectPublisher());
    expect(await overlap(stop, (c) => apply(c, second))).toBe("MP409");
    expect((await state()).s).toBe("withdrawn");
  });
});
