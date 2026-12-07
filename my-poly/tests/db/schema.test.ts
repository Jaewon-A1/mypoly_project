// Migration과 Seed의 **정적 검사**. SQL을 실행하지 않으므로 문법·제약·트리거·RLS의 동작은 확인하지 않는다.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { buildSeed } from "../../scripts/db/seed.ts";
import { createMockRegistry } from "../../data/mock/index.ts";
import { PERMISSIONS } from "../../src/domain/model/source.ts";
import { toRows, sourceRows } from "../../src/server/repositories/rows.ts";
import { mockPolicy } from "../helpers.ts";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const sql = read("supabase/migrations/20261207000000_init.sql");
const tables = new Map(
  [...sql.matchAll(/^create table mypoly\.(\w+) \(\n([\s\S]*?)\n\);/gm)].map((m) => [
    m[1]!,
    [...m[2]!.matchAll(/^ {2}(?!(?:primary|unique|constraint|foreign|check)\b)(\w+) /gm)].map((c) => c[1]!),
  ]),
);

describe("Migration 정적 검사", () => {
  test("요청한 개념의 테이블이 있고 사용자 개인정보·상담 테이블은 없다", () => {
    expect([...tables.keys()].sort()).toEqual([
      "categories", "condition_evidence", "deletion_requests", "duplicate_candidates", "environment", "organizations", "policies",
      "policy_categories", "policy_change_log", "policy_conditions", "policy_regions", "policy_reviews",
      "policy_source_records", "region_successions", "regions", "source_permission_history", "source_permissions",
      "source_region_map", "sources", "sync_logs",
    ]);
    // 이름을 "_"로 나눈 낱말 단위로 본다 ("history"는 해당하지 않는다).
    const words = [...tables.keys(), ...[...tables.values()].flat()].flatMap((n) => n.split("_"));
    for (const banned of ["user", "users", "profile", "consultation", "consult", "session", "story", "birth", "income", "resident", "email", "phone_number"]) {
      expect(words, banned).not.toContain(banned);
    }
  });

  test("행 타입의 열이 테이블에 모두 있다", () => {
    const rows = toRows(mockPolicy("M08"));
    const source = sourceRows(createMockRegistry().get("MOCK-A")!);
    const pairs: [string, object][] = [
      ["policies", rows.policy], ["policy_categories", rows.categories[0]!], ["policy_conditions", rows.conditions[0]!],
      ["condition_evidence", rows.evidence[0]!], ["sources", source.source], ["source_permissions", source.permissions[0]!],
    ];
    for (const [table, row] of pairs) {
      for (const column of Object.keys(row)) expect(tables.get(table), `${table}.${column}`).toContain(column);
    }
  });

  test("권한 6종, 기본 미확인, allowed에는 근거·확인일", () => {
    for (const p of PERMISSIONS) expect(sql).toContain(`'${p}'`);
    expect(sql).toContain("status text not null default 'unconfirmed'");
    expect(sql).toContain("status <> 'allowed' or (evidence is not null and checked_at is not null)");
    expect(sql).toContain("enabled boolean not null default false");
  });

  test("RLS는 모든 테이블에 반복 적용하고, 공개 역할에는 부여하지 않는다", () => {
    expect(sql).toContain("select tablename from pg_tables where schemaname = 'mypoly'");
    expect(sql).toContain("enable row level security");
    expect(sql).not.toMatch(/grant [^;]*to (anon|authenticated|public)\b/);
    // 읽기 역할은 검수·원본·이력 테이블을 읽을 수 없다.
    const readerGrant = /grant select on ([^;]+?)\s+to mypoly_reader;/s.exec(sql)![1]!;
    for (const secret of ["policy_reviews", "policy_source_records", "policy_change_log", "sync_logs", "source_permission_history", "mypoly.policies,", "mypoly.sources,"]) {
      expect(readerGrant).not.toContain(secret);
    }
    expect(sql).toContain("security definer set search_path = mypoly, pg_temp");
  });

  test("저장 게이트·환경 분리·완전성·근거 트리거가 정의되어 있다", () => {
    for (const trigger of ["sources_environment", "policies_store_gate", "source_records_store_gate", "policies_origin", "policies_complete", "conditions_evidence", "policies_log", "source_permissions_history"]) {
      expect(sql).toContain(trigger);
    }
  });
});

describe("Seed", () => {
  test("커밋된 파일이 생성기 결과와 같다 (재현성)", () => {
    expect(read("supabase/seed.sql")).toBe(buildSeed());
  });

  test("가상 환경이며 저장 권한 없는 출처의 정책은 없다", () => {
    const seed = buildSeed();
    expect(seed).toContain("insert into mypoly.environment (data_kind) values ('mock');");
    const policies = seed.split("\n").filter((l) => l.startsWith("insert into mypoly.policies "));
    expect(policies).toHaveLength(51);
    for (const line of policies) {
      expect(line).toContain("[가상]");
      expect(line).not.toMatch(/'R0[123]'|MOCK-UNCONFIRMED|MOCK-CONFLICTING|MOCK-OFF/);
    }
    expect(seed).not.toMatch(/'official'|온통청년/);
  });
});
