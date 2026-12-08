// RT-06 / RAC-12: 원문 변경 감지와 재검수, 구조 변경의 재평가. PGlite와 시험 Supabase에서 실행한다.
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { draftContent, setupApproval } from "./approval-fixture.ts";
import { count, freshDb, rows } from "./pglite.ts";

let db: PGlite;
const POLICY = "M02";
type Leaf = { condition_id: string; node_id: string; parent_node_id: string | null; node_type: string; role: string; position: number; verification_level: number; meaning_confirmed: boolean };
let target: Leaf;
let quote: string;
let field: string;

async function as<T = unknown>(role: string, sql: string, params: unknown[] = []): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    return (await tx.query<{ v: T }>(sql, params)).rows[0]?.v as T;
  });
}
const code = (work: Promise<unknown>) => work.then(() => "ok", (e: { code?: string; message: string }) => e.code ?? e.message);
const revision = async () => Number((await rows<{ r: string }>(db, `select revision as r from mypoly.policy_revisions where policy_id = '${POLICY}'`))[0]!.r);
const policy = async () => (await rows<{ publish_state: string; review_status: string; eligibility_completeness: string }>(db,
  `select publish_state, review_status, eligibility_completeness from mypoly.policies where id = '${POLICY}'`))[0]!;
const level = async () => (await rows<{ l: number }>(db, `select verification_level as l from mypoly.policy_conditions where policy_id = '${POLICY}' and condition_id = '${target.condition_id}'`))[0]!.l;
const create = async () => Number(await as("mypoly_editor", "select mypoly.create_draft($1, $2, $3, 'editor-test') as v",
  [POLICY, await revision(), JSON.stringify(await draftContent(db, POLICY, "[가상] 수정안"))]));
const unconfirmed = async (draft: number) => (await rows<{ n: number }>(db, `select count(*)::int as n from mypoly.policy_drafts d, jsonb_array_elements(d.content -> 'conditions') c
  where d.id = ${draft} and c ->> 'node_type' = 'condition' and (c ->> 'verification_level')::int < 4`))[0]!.n;
async function reviewed() {
  const draft = await create();
  await as("mypoly_editor", "select mypoly.submit_draft($1, 1) as v", [draft]);
  await as("mypoly_reviewer", "select mypoly.review_draft($1, 1, true, $2, false, null, 'r') as v", [draft, await unconfirmed(draft)]);
  return draft;
}
const raw = () => ({ 안내: "[가상]", "사업 개요": "[가상] 개요", [field]: `${quote}` });
/** 수집 역할이 원문을 갱신한다. */
const changeSource = (next: Record<string, string> | null, hash = "v2") => as("mypoly_ingest",
  "update mypoly.policy_source_records set raw = $1, content_hash = $2 where policy_id = 'M02'", [next && JSON.stringify(next), hash]);

beforeEach(async () => {
  db = await freshDb({ seed: true });
  await setupApproval(db);
  target = (await rows<Leaf>(db, `select c.* from mypoly.policy_conditions c join mypoly.condition_evidence e using (policy_id, node_id)
    where c.policy_id = '${POLICY}' order by c.node_id limit 1`))[0]!;
  const e = (await rows<{ quote: string; source_field: string }>(db, `select quote, source_field from mypoly.condition_evidence where policy_id = '${POLICY}' and node_id = '${target.node_id}' limit 1`))[0]!;
  [quote, field] = [e.quote, e.source_field];
  await db.exec(`update mypoly.policy_conditions set verification_level = 4 where policy_id = '${POLICY}' and node_type = 'condition'`);
  // 모든 근거가 원문에 있도록 시험 원문을 만든다.
  const fields = await rows<{ source_field: string; text: string }>(db, `select source_field, string_agg(quote, ' / ') as text from mypoly.condition_evidence where policy_id = '${POLICY}' group by 1`);
  const initial = { 안내: "[가상]", "사업 개요": "[가상] 개요", ...Object.fromEntries(fields.map((f) => [f.source_field, f.text])) };
  await db.query("insert into mypoly.policy_source_records (source_id, external_id, policy_id, raw, content_hash) select source_id, external_id, id, $1, 'v1' from mypoly.policies where id = 'M02' on conflict (source_id, external_id) do update set raw = excluded.raw, content_hash = 'v1', policy_id = 'M02'", [JSON.stringify(initial)]);
}, 60_000);
afterEach(() => db.close());

test("RT-06 RAC-12-1 원문이 바뀌기 전에 만든 초안은 검수 완료도 게시도 할 수 없다", async () => {
  const done = await reviewed();
  await changeSource({ ...raw(), "사업 개요": "[가상] 새 개요" });
  expect(await code(as("mypoly_publisher", "select mypoly.apply_draft($1, 1, $2, 'p') as v", [done, await revision()]))).toBe("MP409");
  expect(await count(db, `mypoly.policy_drafts where id = ${done} and state = 'approved'`)).toBe(0);
  await db.exec(`update mypoly.policy_drafts set state = 'discarded' where id = ${done}`);
  const open = await create();
  await changeSource({ ...raw(), "사업 개요": "[가상] 또 바뀜" }, "v3");
  expect(await code(as("mypoly_reviewer", "select mypoly.review_condition($1, 1, $2, 'approved', true, null, 'r') as v", [open, target.condition_id]))).toBe("MP409");
});

test("RAC-12-2 근거 문장이 사라지면 그 조건을 L2로 낮추고 공개를 보류한다", async () => {
  await changeSource({ ...raw(), [field]: "[가상] 전혀 다른 문장" });
  expect(await level()).toBe(2);
  expect(await policy()).toMatchObject({ publish_state: "held" });
  expect(await count(db, `mypoly.published_policies where id = '${POLICY}'`)).toBe(0);
  expect(await rows(db, "select held, $$" + target.condition_id + "$$ = any(invalid_conditions) as listed from mypoly.source_changes")).toEqual([{ held: true, listed: true }]);
  expect(await count(db, "mypoly.publish_events where policy_id = 'M02' and reason = '원문 변경' and actor_role = 'source-monitor'")).toBe(1);
});

test("RAC-12-3 근거 문장이 남아도 같은 항목에 예외가 추가되면 낮추고 보류한다", async () => {
  await changeSource({ ...raw(), [field]: `${quote} 단, [가상] 예외가 생겼어요.` });
  expect(await level()).toBe(3);
  expect((await policy()).publish_state).toBe("held");
});

const stored = async () => (await rows<{ raw: Record<string, string> }>(db, "select raw from mypoly.policy_source_records where policy_id = 'M02'"))[0]!.raw;
const values = () => rows(db, "select value as v, verification_level as l from mypoly.policy_conditions where policy_id = 'M02' order by node_id");

test("RAC-15-1 공백·줄바꿈·NFC만 다른 변경은 게시·수준·검수 상태를 바꾸지 않는다", async () => {
  await db.exec("update mypoly.policies set review_status = 'done' where id = 'M02'");
  const before = await values();
  const same = Object.fromEntries(Object.entries(await stored()).map(([k, v]) => [k, `  ${v.replaceAll(" ", " \n\t ").normalize("NFD")}\r\n`]));
  await changeSource(same);
  expect(await policy()).toMatchObject({ publish_state: "published", review_status: "done" });
  expect(await values()).toEqual(before);
  expect(await rows(db, "select changed_fields, held from mypoly.source_changes")).toEqual([{ changed_fields: [], held: false }]);
});

test.each(["안내", "사업 개요", "사업명", "지원 내용", "신청 방법", "신청 링크", "문의처"])("RAC-15-2 %s의 글이 바뀌면 보류한다", async (name) => {
  const all = { ...(await stored()), [name]: "[가상] 처음 값" };
  await db.query("update mypoly.policy_source_records set raw = $1 where policy_id = 'M02'", [JSON.stringify(all)]);
  await changeSource({ ...all, [name]: "[가상] 바뀐 값" });
  expect(await policy()).toMatchObject({ publish_state: "held" });
});

test("RAC-15-2 공백을 지워 낱말이 붙는 변경은 의미 변경으로 본다", async () => {
  const all = await stored();
  await changeSource({ ...all, "사업 개요": all["사업 개요"]!.replace(" ", "") });
  expect((await policy()).publish_state).toBe("held");
});

test("RAC-15-3 항목이 추가되거나 삭제되면 보류한다", async () => {
  const rest = Object.fromEntries(Object.entries(await stored()).filter(([k]) => k !== "사업 개요"));
  await changeSource(rest);
  expect((await policy()).publish_state).toBe("held");
});

describe("RAC-15-4·5 출처별로 검증 등록한 무관 항목", () => {
  const register = (name: string) => db.exec(`insert into mypoly.source_harmless_fields (source_id, field, evidence, verified_on, verified_by_role)
    values ('MOCK-A', '${name}', '[가상] 확인 근거', '2026-12-08', 'rights-test')`);

  test("등록한 항목만 바뀌면 유지하고 재검수를 표시하며, 조건 값은 고치지 않는다", async () => {
    await db.exec("update mypoly.policies set review_status = 'done' where id = 'M02'");
    await register("사업 개요");
    const before = await values();
    await changeSource({ ...(await stored()), "사업 개요": "[가상] 홍보 문구만 바뀜" });
    expect(await policy()).toMatchObject({ publish_state: "published", review_status: "needs_rereview" });
    expect(await values()).toEqual(before);
  });
  test("등록하지 않은 항목이 함께 바뀌면 보류한다", async () => {
    await register("사업 개요");
    await changeSource({ ...(await stored()), "사업 개요": "[가상] 새 문구", 안내: "[가상] 새 안내" });
    expect((await policy()).publish_state).toBe("held");
  });
  test("등록한 항목이라도 근거가 사라지면 보류한다", async () => {
    await register(field);
    await changeSource({ ...(await stored()), [field]: "[가상] 전혀 다른 문장" });
    expect(await level()).toBe(2);
    expect((await policy()).publish_state).toBe("held");
  });
  test("검수·수집 역할은 등록할 수 없다", async () => {
    for (const role of ["mypoly_editor", "mypoly_reviewer", "mypoly_publisher", "mypoly_ingest"]) {
      const sql = "insert into mypoly.source_harmless_fields values ('MOCK-A', 'x', 'y', '2026-12-08', 'z')";
      expect(await code(as(role, sql)), role).toBe("42501");
    }
  });
});

test("RAC-12-5 원문이 없어지면 보류하고, 내용이 같으면 아무것도 하지 않는다", async () => {
  await changeSource(raw(), "v1");
  expect(await count(db, "mypoly.source_changes")).toBe(0);
  await changeSource(null);
  expect((await policy()).publish_state).toBe("held");
});

test("RAC-13-1 묶음 종류를 바꾸면 그 아래 조건의 L4가 풀리고 전체 확정이 풀린다", async () => {
  const content = await draftContent(db, POLICY, "[가상] 구조 변경");
  const grouped = structuredClone(content);
  const leaf = grouped.conditions.find((c) => c.condition_id === target.condition_id)!;
  grouped.conditions.push({ ...leaf, node_id: "g1", parent_node_id: leaf.parent_node_id, node_type: "any_of", condition_id: null, kind: null, constraint_state: null, value: null, original_text: null, structured_by: null, verification_level: null });
  leaf.parent_node_id = "g1";
  grouped.policy.eligibility_completeness = "complete";
  const draft = Number(await as("mypoly_editor", "select mypoly.create_draft($1, $2, $3, 'e') as v", [POLICY, await revision(), JSON.stringify(grouped)]));
  const saved = (await rows<{ content: { policy: { eligibility_completeness: string }; conditions: Leaf[] } }>(db, `select content from mypoly.policy_drafts where id = ${draft}`))[0]!.content;
  expect(saved.policy.eligibility_completeness).not.toBe("complete");
  expect(saved.conditions.find((c) => c.condition_id === target.condition_id)!.verification_level).toBeLessThan(4);
});
