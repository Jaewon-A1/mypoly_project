// KI-52 후속 Migration의 단일 접속 동작. 경쟁 상태는 concurrency.supabase.test.ts가 확인한다 (PGlite는 접속이 하나다).
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, test } from "vitest";
import { attempt, count, freshDb, rows } from "./pglite.ts";

let db: PGlite;
beforeAll(async () => {
  db = await freshDb({ seed: true });
});
afterAll(() => db.close());

const revision = async (id: string) => Number((await rows<{ r: string }>(db, `select revision as r from mypoly.policy_revisions where policy_id = '${id}'`))[0]?.r ?? -1);

test("정책마다 번호가 있고 조건·근거·정책 변경이 번호를 올린다", async () => {
  expect(await count(db, "mypoly.policy_revisions")).toBe(await count(db, "mypoly.policies"));
  for (const sql of [
    "update mypoly.policies set review_reason = null where id = 'B01'",
    "update mypoly.policy_conditions set original_text = original_text where policy_id = 'B01'",
    "update mypoly.condition_evidence set quote = quote where policy_id = 'B01'",
  ]) {
    const before = await revision("B01");
    await db.exec(sql);
    expect(await revision("B01"), sql).toBeGreaterThan(before);
  }
});

test("정책을 삭제하면 번호도 지워지고, 없는 정책은 잠글 수 없다", async () => {
  await db.exec("delete from mypoly.policies where id = 'B01'");
  expect(await revision("B01")).toBe(-1);
  expect((await rows<{ r: string | null }>(db, "select mypoly.lock_policy('B01') as r"))[0]!.r).toBeNull();
});

test("완전 확정의 L4 기준은 그대로다", async () => {
  const [{ id }] = await rows<{ id: string }>(db, `select p.id from mypoly.policies p join mypoly.policy_conditions c on c.policy_id = p.id
    where c.node_type = 'condition' and c.verification_level < 4 order by 1 limit 1`) as [{ id: string }];
  expect((await attempt(db, `update mypoly.policies set eligibility_completeness = 'complete', review_status = 'done' where id = '${id}'`))?.message)
    .toContain("below level 4");
});
