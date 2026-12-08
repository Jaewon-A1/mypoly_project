// SQL 실제 실행 검증 (PGlite). 로컬 Supabase나 운영 환경의 검증이 아니다.
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { attempt, count, freshDb, MIGRATIONS, rows, SEED } from "./pglite.ts";

let db: PGlite;
beforeAll(async () => { db = await freshDb({ seed: true }); }, 60_000);
afterAll(async () => { await db.close(); });

const fails = async (sql: string, code: string, role?: string) => {
  const error = await attempt(db, sql, role);
  expect(error?.code, `${sql} → ${error?.message ?? "성공함"}`).toBe(code);
};
const succeeds = async (sql: string, role?: string) => expect(await attempt(db, sql, role), sql).toBeNull();
const CHECK = "23514", FK = "23503", UNIQUE = "23505", NOT_NULL = "23502", DENIED = "42501", RAISED = "P0001";
/** M02의 모든 열을 복사해 일부만 바꾼 새 정책 */
const copy = (set: string) =>
  `create temp table p on commit drop as select * from mypoly.policies where id = 'M02';
   update p set id = 'T1', external_id = 'T1';
   update p set ${set};
   insert into mypoly.policies select * from p`;

describe("Migration", () => {
  test("28개 테이블(초기 20 + 개정 번호·초안·게시 기록·조건 검수·초안 이력·원문 변경·무관 항목·구조화 작업), 전부 RLS, 뷰·함수·인덱스·트리거 생성", async () => {
    expect(await count(db, "pg_tables where schemaname = 'mypoly'")).toBe(28);
    expect(await count(db, "pg_tables where schemaname = 'mypoly' and tablename in ('policy_revisions', 'policy_drafts', 'publish_events', 'draft_condition_reviews', 'draft_events', 'source_changes', 'source_harmless_fields', 'structuring_jobs')")).toBe(8);
    expect(await count(db, "pg_tables where schemaname = 'mypoly' and not rowsecurity")).toBe(0);
    expect(await count(db, "pg_views where schemaname = 'mypoly'")).toBe(6);
    expect(await count(db, "pg_indexes where schemaname = 'mypoly' and indexname in ('policies_publish_idx','policy_one_primary_category','policy_conditions_pkey')")).toBe(3);
    expect(await count(db, "pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'mypoly' and not t.tgisinternal")).toBeGreaterThanOrEqual(14);
  });

  test("빈 DB에서 두 번 만들어도 같은 구조 (재현성)", async () => {
    const shape = (d: PGlite) => rows(d, "select table_name, column_name, data_type, is_nullable from information_schema.columns where table_schema = 'mypoly' order by 1, 2");
    const other = await freshDb();
    expect(await shape(other)).toEqual(await shape(db));
    await other.close();
  }, 60_000);

  test("이미 적용한 DB에 다시 실행하면 거절되고 아무것도 바뀌지 않는다", async () => {
    await expect(db.exec(MIGRATIONS[0]!)).rejects.toThrow(/already exists/);
    await db.exec("rollback");
    expect(await count(db, "mypoly.policies")).toBe(51);
  });
});

describe("Seed", () => {
  test("저장 51건, 조회 가능 51건, 권한 없는 출처의 정책 0건", async () => {
    expect([await count(db, "mypoly.policies"), await count(db, "mypoly.published_policies")]).toEqual([51, 51]);
    expect(await count(db, "mypoly.sources")).toBe(5);
    expect(await count(db, "mypoly.policies where source_id not in ('MOCK-A','MOCK-B')")).toBe(0);
    expect(await count(db, "mypoly.policies where title not like '[가상]%' or data_origin <> 'mock'")).toBe(0);
  });

  test("다시 실행하면 거절되고 중복이 생기지 않는다", async () => {
    await expect(db.exec(SEED)).rejects.toMatchObject({ code: UNIQUE });
    await db.exec("rollback");
    expect([await count(db, "mypoly.policies"), await count(db, "mypoly.sources")]).toEqual([51, 5]);
  });

  test("중간에 실패하면 전체가 되돌아간다", async () => {
    const empty = await freshDb();
    const broken = SEED.replace("insert into mypoly.policy_conditions (", "insert into mypoly.no_such_table (");
    expect(broken).not.toBe(SEED);
    await expect(empty.exec(broken)).rejects.toThrow();
    await empty.exec("rollback");
    expect([await count(empty, "mypoly.policies"), await count(empty, "mypoly.sources"), await count(empty, "mypoly.environment")]).toEqual([0, 0, 0]);
    await empty.close();
  }, 60_000);
});

describe("제약조건", () => {
  test("기본키·UNIQUE", async () => {
    await fails(copy("id = 'M02'"), UNIQUE);
    await fails(copy("external_id = 'M02'"), UNIQUE);
    await fails("insert into mypoly.policy_categories values ('M02', 'housing', true, 9)", UNIQUE);
  });
  test("외래키", async () => {
    await fails(copy("source_id = 'NOPE'"), RAISED); // 저장 게이트가 먼저 막는다
    await fails("insert into mypoly.policy_categories values ('M02', 'nope', false, 9)", FK);
    await fails("insert into mypoly.policy_regions values ('M02', 'ZZ', 'residence')", FK);
    await fails("delete from mypoly.sources where id = 'MOCK-A'", FK);
  });
  test("NOT NULL·CHECK·타입", async () => {
    await fails(copy("title = null"), NOT_NULL);
    await fails(copy("title = ''"), CHECK);
    await fails(copy("source_url = 'javascript:alert(1)'"), CHECK);
    await fails(copy("apply_end_time = '25:00'"), CHECK);
    await fails(copy("review_status = 'ok'"), CHECK);
    await fails(copy("eligibility_completeness = 'complete', review_status = 'not_reviewed'"), CHECK);
    await fails("update mypoly.policies set verified_at = '2026-02-30' where id = 'M02'", "22008");
    await fails("update mypoly.policies set program_year = 'abc' where id = 'M02'", "22P02");
    await fails("update mypoly.policy_conditions set verification_level = 5 where policy_id = 'M02' and node_id = 'r0'", CHECK);
    await fails("update mypoly.policy_conditions set kind = null where policy_id = 'M02' and node_id = 'r0'", CHECK);
    await fails("update mypoly.policy_conditions set value = null where policy_id = 'M02' and node_id = 'r0'", CHECK);
    await fails("insert into mypoly.duplicate_candidates values ('M02', 'M01', 'x', 'open')", CHECK);
  });
  test("allowed 권한에는 근거와 확인일, 기본값은 미확인", async () => {
    await fails("update mypoly.source_permissions set evidence = null where source_id = 'MOCK-A' and permission = 'publish'", CHECK);
    await fails("update mypoly.source_permissions set checked_at = null where source_id = 'MOCK-A' and permission = 'publish'", CHECK);
    await db.exec("begin");
    await db.exec("insert into mypoly.source_permissions (source_id, permission) values ('MOCK-OFF', 'commercial')");
    expect((await rows(db, "select status from mypoly.source_permissions where source_id = 'MOCK-OFF' and permission = 'commercial'"))[0]).toEqual({ status: "unconfirmed" });
    await db.exec("rollback");
  });
});

describe("가상·실제 분리", () => {
  test("실제 출처·공식 정책은 가상 DB에 들어오지 않는다", async () => {
    await fails("insert into mypoly.sources (id, name) values ('S01', '실제 출처 흉내')", RAISED);
    await fails(copy("data_origin = 'official'"), RAISED);
  });
  test("데이터가 있는 DB의 환경 종류는 바꾸거나 지울 수 없다", async () => {
    await fails("update mypoly.environment set data_kind = 'real'", RAISED);
    await fails("delete from mypoly.environment", RAISED);
  });
  test("환경을 정하지 않은 DB에는 출처를 넣을 수 없다", async () => {
    const empty = await freshDb();
    expect((await attempt(empty, "insert into mypoly.sources (id, name) values ('X', 'x')"))?.code).toBe(RAISED);
    await empty.close();
  }, 60_000);
});

const permission = (name: string, status: string, source = "MOCK-A") =>
  `update mypoly.source_permissions set status = '${status}' where source_id = '${source}' and permission = '${name}'`;
/** 권한을 바꾼 상태에서 확인하고 되돌린다. */
async function changed(sql: string, check: () => Promise<void>) {
  await db.exec("begin");
  try {
    await db.exec(sql);
    await check();
  } finally {
    await db.exec("rollback");
  }
}

describe("출처별 이용 권한", () => {
  test("수집·저장·가공 권한이 없는 출처의 정책은 저장되지 않는다", async () => {
    await fails(`${permission("collect", "unconfirmed")}; ${copy("benefit_text = 'x'")}`, RAISED);
    const insert = copy("source_id = 'MOCK-UNCONFIRMED'");
    await fails(insert, RAISED);
    await fails(`${permission("store", "unconfirmed")}; ${copy("benefit_text = 'x'")}`, RAISED);
    await fails(`${permission("process", "unconfirmed")}; ${copy("benefit_text = 'x'")}`, RAISED);
    await fails(`update mypoly.sources set enabled = false where id = 'MOCK-A'; ${copy("benefit_text = 'x'")}`, RAISED);
    await succeeds(copy("benefit_text = 'x'"));
  });

  test("원본 기록은 저장 권한만으로, 가공 권한 없이도 보관할 수 있다", async () => {
    await succeeds(`${permission("process", "unconfirmed")};
      insert into mypoly.policy_source_records (source_id, external_id, content_hash) values ('MOCK-A', 'raw1', 'h')`);
    await fails("insert into mypoly.policy_source_records (source_id, external_id, content_hash) values ('MOCK-UNCONFIRMED', 'raw1', 'h')", RAISED);
  });

  for (const name of ["collect", "store", "process", "publish"]) {
    for (const status of ["unconfirmed", "conflicting", "forbidden"]) {
      test(`${name}=${status}: 저장분은 남지만 조회에서 즉시 빠진다`, async () => {
        await changed(permission(name, status), async () => {
          expect([await count(db, "mypoly.policies"), await count(db, "mypoly.published_policies")]).toEqual([51, 3]);
          expect(await count(db, "mypoly.published_conditions where policy_id like 'M%'")).toBe(0);
          expect(await count(db, "mypoly.published_evidence where policy_id like 'M%'")).toBe(0);
        });
      });
    }
  }

  test("AI 전송·상업 이용 권한은 별도 관리라 조회에 영향이 없다", async () => {
    for (const name of ["ai_transfer", "commercial"]) {
      await changed(`insert into mypoly.source_permissions (source_id, permission, status) values ('MOCK-A', '${name}', 'forbidden')
        on conflict (source_id, permission) do update set status = 'forbidden'`, async () => {
        expect(await count(db, "mypoly.published_policies")).toBe(51);
      });
    }
  });

  test("권한을 잃은 뒤에도 보류(held)로 바꾸거나 삭제할 수 있고, 내용 수정은 막힌다", async () => {
    await succeeds(`${permission("store", "forbidden")}; update mypoly.policies set publish_state = 'held' where id = 'M02'`);
    await succeeds(`${permission("store", "forbidden")}; delete from mypoly.policies where id = 'M02'`);
    await fails(`${permission("store", "forbidden")}; update mypoly.policies set benefit_text = '새 값' where id = 'M02'`, RAISED);
    await fails(`${permission("store", "forbidden")}; update mypoly.policies set publish_state = 'held', benefit_text = '새 값' where id = 'M02'`, RAISED);
  });

  test("AC-17-5 권한의 추가·변경·삭제가 이력에 남는다", async () => {
    await changed(`${permission("publish", "forbidden")}; delete from mypoly.source_permissions where source_id = 'MOCK-A' and permission = 'publish'`, async () => {
      const log = await rows<{ status: string }>(db, "select status from mypoly.source_permission_history where source_id = 'MOCK-A' and permission = 'publish' order by id");
      expect(log.map((r) => r.status)).toEqual(["allowed", "forbidden", "deleted"]);
    });
  });
});

describe("검증 수준·근거·검수·이력", () => {
  test("complete는 모든 조건이 L4일 때만", async () => {
    await fails("update mypoly.policy_conditions set verification_level = 3 where policy_id = 'M02' and node_id = 'r0'", RAISED);
    await succeeds(`update mypoly.policy_conditions set verification_level = 1 where policy_id = 'M02' and node_id = 'r0';
      update mypoly.policies set eligibility_completeness = 'partial', review_status = 'needs_rereview' where id = 'M02'`);
    await fails("update mypoly.policies set eligibility_completeness = 'complete', review_status = 'done' where id = 'M32'", RAISED);
  });

  test("AC-16-1 근거 없는 구조화 조건은 만들 수도, 근거를 지울 수도 없다", async () => {
    await fails(`insert into mypoly.policy_conditions (policy_id, node_id, position, role, node_type, condition_id, kind, constraint_state, value, structured_by, verification_level)
      values ('M32', 'r9', 9, 'required', 'condition', 'new', 'age', 'specified', '{"min":19}', 'manual', 4)`, RAISED);
    await fails("delete from mypoly.condition_evidence where policy_id = 'M02' and node_id = 'r0'", RAISED);
    await succeeds("delete from mypoly.policy_conditions where policy_id = 'M02' and node_id = 'r0'");
  });

  test("다른 출처의 원문을 근거로 붙일 수 없다", async () => {
    await fails("update mypoly.condition_evidence set source_id = 'MOCK-B' where policy_id = 'M02' and node_id = 'r0'", RAISED);
  });

  test("조건 트리: AND·OR·제외가 보존되고 부모를 지우면 자식도 지워진다", async () => {
    const tree = await rows(db, "select node_id, node_type, parent_node_id, role from mypoly.policy_conditions where policy_id = 'M19' order by node_id");
    expect(tree).toEqual([
      { node_id: "r0", node_type: "condition", parent_node_id: null, role: "required" },
      { node_id: "r1", node_type: "any_of", parent_node_id: null, role: "required" },
      { node_id: "r1.0", node_type: "condition", parent_node_id: "r1", role: "required" },
      { node_id: "r1.1", node_type: "condition", parent_node_id: "r1", role: "required" },
      { node_id: "x0", node_type: "condition", parent_node_id: null, role: "exclusion" },
    ]);
    expect(await count(db, "mypoly.policy_conditions where policy_id = 'M20' and node_type = 'all_of'")).toBe(1);
    await changed("delete from mypoly.policy_conditions where policy_id = 'M19' and node_id = 'r1'", async () => {
      expect(await count(db, "mypoly.policy_conditions where policy_id = 'M19'")).toBe(2);
    });
    await fails("update mypoly.policy_conditions set parent_node_id = 'zz' where policy_id = 'M19' and node_id = 'r1.0'", FK);
  });

  test("변경 전 값이 이력에 남고 updated_at이 갱신된다", async () => {
    await changed(`update mypoly.policies set review_status = 'in_review', eligibility_completeness = 'partial' where id = 'M02';
      update mypoly.policy_conditions set assumed = true where policy_id = 'M32' and node_id = 'r0'`, async () => {
      const log = await rows(db, "select table_name, operation, old_row ->> 'review_status' as status, old_row ->> 'assumed' as assumed from mypoly.policy_change_log order by id");
      expect(log).toEqual([
        { table_name: "policies", operation: "update", status: "done", assumed: null },
        { table_name: "policy_conditions", operation: "update", status: null, assumed: "false" },
      ]);
      expect(await count(db, "mypoly.policies where id = 'M02' and updated_at > created_at")).toBe(1);
    });
  });
});

const INGEST = "mypoly_ingest", READER = "mypoly_reader";

describe("접근 권한 (역할을 바꿔 실행)", () => {
  test("읽기 역할: 공개 뷰만 읽고, 검수·원본·이력·원표는 읽지 못한다", async () => {
    for (const view of ["published_policies", "published_conditions", "published_evidence", "published_categories", "published_sources", "published_permissions", "categories", "regions", "environment"]) {
      await succeeds(`select * from mypoly.${view}`, READER);
    }
    await db.exec("begin; set local role mypoly_reader");
    expect(await count(db, "mypoly.published_policies")).toBe(51);
    await db.exec("rollback");
    for (const table of ["policies", "sources", "source_permissions", "policy_conditions", "condition_evidence", "policy_reviews", "policy_source_records", "policy_change_log", "sync_logs", "source_permission_history"]) {
      await fails(`select * from mypoly.${table}`, DENIED, READER);
    }
  });

  test("읽기 역할은 아무것도 쓰거나 만들 수 없다", async () => {
    await fails("update mypoly.published_policies set title = 'x' where id = 'M02'", DENIED, READER);
    await fails("delete from mypoly.published_policies", DENIED, READER);
    await fails("insert into mypoly.categories values ('x', 'x')", DENIED, READER);
    await fails("create table mypoly.x (a int)", DENIED, READER);
    await fails("create function mypoly.leak() returns int language sql as 'select 1'", DENIED, READER);
    await fails("select mypoly.log_change()", DENIED, READER);
    await fails("alter table mypoly.policies disable row level security", DENIED, READER);
  });

  test("Supabase 공개 역할(흉내)은 스키마에 접근할 수 없다", async () => {
    for (const role of ["anon", "authenticated"]) {
      await fails("select * from mypoly.published_policies", DENIED, role);
      await fails("select * from mypoly.categories", DENIED, role);
      await fails("select mypoly.can('MOCK-A', 'publish')", DENIED, role);
    }
  });

  test("쓰기 역할은 수정할 수 있지만 이력·검수 기록을 고치거나 지우거나 위조할 수 없다", async () => {
    await succeeds("update mypoly.policies set publish_state = 'held' where id = 'M02'", INGEST);
    await succeeds("insert into mypoly.policy_reviews (policy_id, action, reviewer_role) values ('M02', 'approve', 'reviewer-1')", INGEST);
    for (const table of ["policy_change_log", "source_permission_history", "policy_reviews"]) {
      await fails(`delete from mypoly.${table}`, DENIED, INGEST);
      await fails(`truncate mypoly.${table}`, DENIED, INGEST);
    }
    await fails("update mypoly.policy_reviews set note = 'x'", DENIED, INGEST);
    await fails("insert into mypoly.policy_change_log (policy_id, table_name, operation, old_row) values ('M02', 'policies', 'update', '{}')", DENIED, INGEST);
    await fails("insert into mypoly.source_permission_history (source_id, permission, status) values ('MOCK-A', 'publish', 'allowed')", DENIED, INGEST);
    await fails("drop table mypoly.policies", DENIED, INGEST);
    await fails("alter table mypoly.policies disable trigger all", DENIED, INGEST);
  });

  test("쓰기 역할도 게이트를 우회할 수 없다", async () => {
    const asTemp = (sql: string) => sql.replace("create temp table p on commit drop as", "create temp table p as");
    // 보류로 넣어도 권한 없는 출처는 저장 게이트가 거절한다.
    await fails(asTemp(copy("source_id = 'MOCK-UNCONFIRMED', publish_state = 'held'")), RAISED, INGEST);
    // 게시 상태로 넣는 것은 그 전에 거절된다 (KI-58).
    await fails(asTemp(copy("source_id = 'MOCK-UNCONFIRMED'")), "MP403", INGEST);
  });

  test("RLS: 정책이 없는 역할은 SELECT 권한을 받아도 한 행도 보지 못한다", async () => {
    await changed("create role probe nologin; grant usage on schema mypoly to probe; grant select on mypoly.policies to probe; set local role probe", async () => {
      expect(await count(db, "mypoly.policies")).toBe(0);
    });
  });

  test("우회 경로의 확인: 소유자와 BYPASSRLS 역할(service_role)은 RLS를 무시한다", async () => {
    expect(await count(db, "mypoly.policies")).toBe(51); // 지금 접속은 슈퍼유저
    await changed("grant usage on schema mypoly to service_role; grant select on mypoly.policies to service_role; set local role service_role", async () => {
      expect(await count(db, "mypoly.policies")).toBe(51);
    });
  });

  test("정의자 권한 함수는 search_path가 고정되어 있다", async () => {
    expect(await count(db, "pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'mypoly' and p.prosecdef and p.proconfig is null")).toBe(0);
  });
});

describe("철회 후 삭제와 남는 사본", () => {
  const record = "insert into mypoly.policy_source_records (source_id, external_id, policy_id, content_hash) values ('MOCK-A', 'raw1', 'M02', 'h')";
  const revoke = permission("store", "forbidden");

  test("저장 권한이 철회된 뒤에도 원본 기록이 연결된 정책을 삭제할 수 있다", async () => {
    await succeeds(`${record}; ${revoke}; delete from mypoly.policies where id = 'M02'`);
    await succeeds(`${record}; ${revoke}; delete from mypoly.policy_source_records where source_id = 'MOCK-A'`);
    await fails(`${record}; ${revoke}; update mypoly.policy_source_records set content_hash = 'new'`, RAISED);
  });

  test("정책을 지워도 검수 기록과 변경 전 사본이 남는다 (보관 정책에서 함께 처리해야 함)", async () => {
    await changed(`insert into mypoly.policy_reviews (policy_id, action, reviewer_role) values ('M02', 'approve', 'reviewer-1');
      delete from mypoly.policies where id = 'M02'`, async () => {
      expect(await count(db, "mypoly.policy_reviews where policy_id = 'M02'")).toBe(1);
      expect(await count(db, "mypoly.policy_change_log where policy_id = 'M02' and table_name = 'policies' and old_row ? 'title'")).toBe(1);
    });
    await fails("insert into mypoly.policy_reviews (policy_id, action, reviewer_role) values ('NOPE', 'approve', 'r')", RAISED);
  });

  test("쓰기 역할은 출처·권한·환경을 바꿀 수 없다 (스스로 권한을 허용할 수 없다)", async () => {
    await fails(permission("publish", "allowed", "MOCK-UNCONFIRMED"), DENIED, INGEST);
    await fails("insert into mypoly.source_permissions (source_id, permission) values ('MOCK-OFF', 'commercial')", DENIED, INGEST);
    await fails("update mypoly.sources set enabled = true", DENIED, INGEST);
    await fails("update mypoly.environment set data_kind = 'real'", DENIED, INGEST);
    await succeeds("select * from mypoly.source_permissions", INGEST);
  });
});
