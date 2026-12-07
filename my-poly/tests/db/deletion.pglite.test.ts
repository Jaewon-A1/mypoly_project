// 이용 권한 철회 데이터의 삭제 절차 (가상 데이터). 파일·백업·서버 로그의 사본은 다루지 않는다.
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { attempt, count, freshDb, rows } from "./pglite.ts";

const MARK = "삭제표식QZ";
let db: PGlite;

beforeEach(async () => {
  db = await freshDb({ seed: true });
  // 내용이 남을 수 있는 모든 곳에 표식을 넣는다: 현재 값, 변경 전 사본, 원본, 검수 메모, 기관, 지역 대응
  await db.exec(`
    update mypoly.policies set title = '[가상] ${MARK}-1' where id = 'M02';
    update mypoly.policies set title = '[가상] ${MARK}-2' where id = 'M02';
    update mypoly.policy_conditions set original_text = '${MARK}' where policy_id = 'M32' and node_id = 'r0';
    update mypoly.policies set title = '[가상] ${MARK}-3' where id = 'M03';
    delete from mypoly.policies where id = 'M03';
    insert into mypoly.policy_source_records (source_id, external_id, policy_id, raw, content_hash)
      values ('MOCK-A', 'raw1', 'M02', '{"t":"${MARK}"}', '${MARK}');
    insert into mypoly.policy_reviews (policy_id, action, reviewer_role, note, source_url, source_hash)
      values ('M02', 'approve', 'reviewer-1', '${MARK}', 'https://example.invalid/${MARK}', '${MARK}');
    insert into mypoly.organizations (id, org_type, source_id, external_id, name, verified_at)
      values ('O1', 'youth_center', 'MOCK-A', 'o1', '${MARK}', '2026-12-07');
    insert into mypoly.source_region_map (source_id, source_code) values ('MOCK-A', '${MARK}');
  `);
}, 60_000);
afterEach(async () => { await db.close(); });

/** 스키마의 모든 테이블에서 표식이 든 행의 수 */
async function marked(): Promise<Record<string, number>> {
  const found: Record<string, number> = {};
  for (const { tablename } of await rows<{ tablename: string }>(db, "select tablename from pg_tables where schemaname = 'mypoly'")) {
    const n = await count(db, `mypoly.${tablename} t where t::text like '%${MARK}%'`);
    if (n) found[tablename] = n;
  }
  return found;
}
const revoke = (name: string) => db.exec(`update mypoly.source_permissions set status = 'forbidden' where source_id = 'MOCK-A' and permission = '${name}'`);
const request = async (scope: "all" | "derived", approved = true) =>
  (await rows<{ id: number }>(db, `insert into mypoly.deletion_requests (source_id, scope, due_basis, due_on, requested_by_role${approved ? ", approved_by_role, approved_on" : ""})
    values ('MOCK-A', '${scope}', 'internal', current_date + 30, 'rights-1'${approved ? ", 'owner-1', current_date" : ""}) returning id::int as id`))[0]!.id;
const run = (id: number) => db.exec(`select mypoly.execute_deletion(${id})`);

describe("철회 데이터 삭제", () => {
  test("승인 전이거나 권한이 철회되지 않았으면 아무것도 지우지 않는다", async () => {
    await expect(run(await request("all", false))).rejects.toThrow(/not approved/);
    await expect(run(await request("all"))).rejects.toThrow(/not revoked/);
    await expect(run(await request("derived"))).rejects.toThrow(/not revoked/);
    expect(await count(db, "mypoly.policies where source_id = 'MOCK-A'")).toBeGreaterThan(0);
  });

  test("저장 철회: 현재 값·변경 사본·원본·검수 메모·기관 정보까지 남지 않고, 최소 감사 기록만 남는다", async () => {
    expect(Object.keys(await marked()).sort()).toEqual([
      "organizations", "policies", "policy_change_log", "policy_conditions", "policy_reviews", "policy_source_records", "source_region_map",
    ]);
    const others = await count(db, "mypoly.policies where source_id <> 'MOCK-A'");
    await revoke("store");
    await run(await request("all"));
    expect(await marked()).toEqual({});
    expect(await count(db, "mypoly.policies where source_id = 'MOCK-A'")).toBe(0);
    expect(await count(db, "mypoly.condition_evidence where source_id = 'MOCK-A'")).toBe(0);
    expect(await count(db, "mypoly.policies")).toBe(others);
    expect(await rows(db, "select action, reviewer_role, note from mypoly.policy_reviews")).toEqual([{ action: "approve", reviewer_role: "reviewer-1", note: null }]);
    const [audit] = await rows<{ done: boolean; n: number }>(db, "select executed_at is not null as done, (deleted ->> 'policies')::int as n from mypoly.deletion_requests where executed_at is not null");
    expect([audit!.done, audit!.n > 0]).toEqual([true, true]);
    expect(await count(db, "mypoly.source_permission_history where source_id = 'MOCK-A'")).toBeGreaterThan(0);
  });

  test("가공만 철회: 원본은 남기고 가공 결과를 지운다", async () => {
    await revoke("process");
    await run(await request("derived"));
    expect(Object.keys(await marked()).sort()).toEqual(["organizations", "policy_source_records", "source_region_map"]);
    expect(await count(db, "mypoly.policy_source_records where policy_id is null")).toBe(1);
  });

  test("백업 복구로 데이터가 되살아나면 같은 요청을 다시 실행해 지운다", async () => {
    await revoke("store");
    const id = await request("all");
    await run(id);
    // 복구를 흉내: 허용 상태에서 다시 들어온 뒤 철회를 재적용
    await db.exec("update mypoly.source_permissions set status = 'allowed' where source_id = 'MOCK-A' and permission = 'store'");
    await db.exec(`insert into mypoly.policy_source_records (source_id, external_id, content_hash) values ('MOCK-A', 'back', '${MARK}')`);
    await revoke("store");
    await run(id);
    expect(await marked()).toEqual({});
  });

  test("삭제 중 실패하면 전부 되돌아간다", async () => {
    await revoke("store");
    const id = await request("all");
    await db.exec(`create function mypoly.boom() returns trigger language plpgsql as 'begin raise exception ''boom''; end';
      create trigger boom before update on mypoly.policy_reviews for each row execute function mypoly.boom()`);
    const before = await marked();
    await expect(run(id)).rejects.toThrow(/boom/);
    expect(await marked()).toEqual(before);
    expect(await count(db, "mypoly.deletion_requests where executed_at is not null")).toBe(0);
  });

  test("기한 규칙: 내부 목표는 30일 이내, 즉시 의무는 당일, 계약 기한은 그대로", async () => {
    const insert = (basis: string, days: number) =>
      attempt(db, `insert into mypoly.deletion_requests (source_id, scope, due_basis, due_on, requested_by_role) values ('MOCK-A', 'all', '${basis}', current_date + ${days}, 'r')`);
    expect((await insert("internal", 31))?.code).toBe("23514");
    expect((await insert("immediate", 1))?.code).toBe("23514");
    expect(await insert("immediate", 0)).toBeNull();
    expect(await insert("contract", 90)).toBeNull();
  });

  test("쓰기·읽기 역할은 삭제를 요청·승인·실행할 수 없다", async () => {
    const id = await request("all");
    for (const role of ["mypoly_ingest", "mypoly_reader", "anon"]) {
      expect((await attempt(db, `select mypoly.execute_deletion(${id})`, role))?.code).toBe("42501");
      expect((await attempt(db, `update mypoly.deletion_requests set approved_by_role = 'x', approved_on = current_date`, role))?.code).toBe("42501");
    }
  });
});
