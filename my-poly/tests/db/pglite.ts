// PGlite(WASM PostgreSQL)로 Migration과 Seed를 실제 실행하는 시험 도구. 운영 DB가 아니다.
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { supabaseDb } from "./supabase.ts";
import type { PolicyStore } from "../../src/server/repositories/db.ts";
import type { Snapshot } from "../../src/server/repositories/rows.ts";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
// 파일 이름 순서가 적용 순서다.
export const MIGRATIONS = readdirSync(new URL("../../supabase/migrations/", import.meta.url)).filter((f) => f.endsWith(".sql")).sort()
  .map((f) => read(`supabase/migrations/${f}`));
export const SEED = read("supabase/seed.sql");

/** Supabase가 미리 만들어 두는 역할을 흉내 낸다. 실제 Supabase의 기본 권한·인증은 재현하지 않는다. */
const SUPABASE_LIKE = "create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;";

/** SUPABASE_TEST_DB_URL이 있으면 같은 테스트를 로컬 Supabase의 PostgreSQL에서 실행한다 (npm run test:supabase). */
export async function freshDb(options: { seed?: boolean } = {}): Promise<PGlite> {
  const url = process.env.SUPABASE_TEST_DB_URL;
  const db = url ? await supabaseDb(url) : await PGlite.create();
  if (!url) await db.exec(SUPABASE_LIKE);
  for (const migration of MIGRATIONS) await db.exec(migration);
  // PostgreSQL 16부터 슈퍼유저가 아닌 생성자는 SET ROLE을 따로 받아야 한다. 시험에서 역할을 바꾸기 위한 것이다.
  if (url) await db.exec("grant mypoly_reader, mypoly_ingest to current_user with inherit false, set true");
  if (options.seed) await db.exec(SEED);
  return db;
}

export const rows = async <T = Record<string, unknown>>(db: PGlite, sql: string): Promise<T[]> =>
  (await db.query<T>(sql)).rows;

export const count = async (db: PGlite, from: string): Promise<number> =>
  (await rows<{ n: number }>(db, `select count(*)::int as n from ${from}`))[0]!.n;

/** 트랜잭션에서 실행하고 항상 되돌린다. 실패하면 SQLSTATE와 메시지, 성공하면 null */
export async function attempt(db: PGlite, sql: string, role?: string): Promise<{ code: string; message: string } | null> {
  await db.exec("begin");
  try {
    if (role) await db.exec(`set local role ${role}`);
    await db.exec(sql);
    // 지연 제약은 커밋 시점에 검사되므로 즉시 검사시킨다.
    await db.exec("set constraints all immediate");
    return null;
  } catch (e) {
    const error = e as { code?: string; message: string };
    return { code: error.code ?? "?", message: error.message };
  } finally {
    await db.exec("rollback");
  }
}

/** 공개 뷰를 읽기 역할로 한 트랜잭션에서 읽는다. 날짜 등은 to_jsonb로 문자열이 된다. */
export function pgliteStore(db: PGlite): PolicyStore {
  const asReader = <T>(work: (query: (sql: string) => Promise<unknown[]>) => Promise<T>) =>
    db.transaction(async (tx) => {
      await tx.exec("set local role mypoly_reader");
      return work(async (sql) => (await tx.query<{ row: unknown }>(`select to_jsonb(t) as row from ${sql} t`)).rows.map((r) => r.row));
    });
  return {
    dataKind: () => asReader(async (q) => ((await q("mypoly.environment"))[0] as { data_kind: "mock" | "real" }).data_kind),
    read: () => asReader(async (q) => ({
      sources: await q("mypoly.published_sources"),
      permissions: await q("mypoly.published_permissions"),
      policies: await q("mypoly.published_policies"),
      categories: await q("mypoly.published_categories"),
      conditions: await q("mypoly.published_conditions"),
      evidence: await q("mypoly.published_evidence"),
    }) as unknown as Snapshot),
  };
}
