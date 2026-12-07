// 가상 데이터 Seed SQL을 만든다. 저장 권한이 있고 켜진 가상 출처의 정책만 넣는다.
// 사용: node scripts/db/seed.ts   (supabase/seed.sql을 다시 쓴다. DB에 접속하지 않는다)
import { writeFileSync } from "node:fs";
import { createMockAdapters, createMockRegistry } from "../../data/mock/index.ts";
import { MOCK_REGIONS } from "../../data/mock/regions.ts";
import { CATEGORIES, CATEGORY_LABEL } from "../../src/domain/model/common.ts";
import { leaves } from "../../src/domain/model/policy.ts";
import { collect } from "../../src/ingestion/adapter.ts";
import { sourceRows, toRows } from "../../src/server/repositories/rows.ts";

const quote = (v: string) => `'${v.replaceAll("'", "''")}'`;

function literal(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "boolean" || typeof v === "number") return String(v);
  if (typeof v === "string") return quote(v);
  if (Array.isArray(v)) return v.length ? `array[${v.map(literal).join(", ")}]::text[]` : "'{}'::text[]";
  return `${quote(JSON.stringify(v))}::jsonb`;
}

function insert(table: string, rows: object[]): string[] {
  return rows.map((row) => {
    const entries = Object.entries(row);
    return `insert into mypoly.${table} (${entries.map(([k]) => k).join(", ")}) values (${entries.map(([k, v]) =>
      k === "value" && v !== null ? `${quote(JSON.stringify(v))}::jsonb` : literal(v)).join(", ")});`;
  });
}

export function buildSeed(): string {
  const registry = createMockRegistry();
  const sources = registry.list().map(sourceRows);
  // 저장 직전의 권한 검사: DB의 게이트와 같은 조건
  const storable = collect(createMockAdapters(), registry).records.filter((r) => (["collect", "store", "process"] as const).every((p) => registry.can(r.sourceId, p)));
  const policies = storable.map((r) => toRows(r.policy));
  const known = new Set(MOCK_REGIONS.map((r) => r.code));
  const policyRegions = storable.flatMap(({ policy }) => {
    const rows = leaves(policy.eligibility.required).flatMap((c) =>
      c.kind === "region" && c.value
        ? c.value.regionCodes.filter((code) => known.has(code)).map((region_code) => ({ policy_id: policy.id, region_code, basis: c.value!.basis }))
        : []);
    return [...new Map(rows.map((r) => [`${r.region_code}|${r.basis}`, r])).values()];
  });

  return [
    "-- [가상] 자동 생성 파일. 고치지 말고 `node scripts/db/seed.ts`로 다시 만든다. 실제 데이터가 아니다.",
    "begin;",
    ...insert("environment", [{ data_kind: "mock" }]),
    ...insert("sources", sources.map((s) => s.source)),
    ...insert("source_permissions", sources.flatMap((s) => s.permissions)),
    ...insert("categories", CATEGORIES.map((code) => ({ code, name: CATEGORY_LABEL[code] }))),
    ...insert("regions", MOCK_REGIONS.map((r) => ({ code: r.code, name: r.name, level: r.level, parent_code: r.parent, is_sample: true }))),
    ...insert("region_successions", MOCK_REGIONS.flatMap((r) => (r.successors ?? []).map((s) => ({ old_code: r.code, new_code: s.code, relation: s.relation })))),
    ...insert("policies", policies.map((p) => p.policy)),
    ...insert("policy_categories", policies.flatMap((p) => p.categories)),
    ...insert("policy_regions", policyRegions),
    ...insert("policy_conditions", policies.flatMap((p) => p.conditions)),
    ...insert("condition_evidence", policies.flatMap((p) => p.evidence)),
    "commit;",
    "",
  ].join("\n");
}

if (process.argv[1]?.endsWith("seed.ts")) {
  writeFileSync(new URL("../../supabase/seed.sql", import.meta.url), buildSeed());
  console.log("supabase/seed.sql을 만들었습니다 (가상 데이터).");
}
