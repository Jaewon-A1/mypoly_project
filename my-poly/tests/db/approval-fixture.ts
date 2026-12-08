// [가상] 게시 승인 시험 도구: 초안 내용 만들기와 아직 공개하지 않은 정책 하나.
import type { PGlite } from "@electric-sql/pglite";
import type { PolicyRows } from "../../src/server/repositories/rows.ts";

export const NEW_POLICY = "NEW1";

type Query = Pick<PGlite, "query">;
const json = async <T>(db: Query, sql: string) => (await db.query<{ row: T }>(sql)).rows.map((r) => r.row);

/** 저장된 정책을 초안 내용 형태로 읽고 제목을 바꾼다. */
export async function draftContent(db: Query, id: string, title: string): Promise<PolicyRows & { policy: PolicyRows["policy"] }> {
  const of = (table: string) => json<never>(db, `select to_jsonb(t) as row from mypoly.${table} t where policy_id = '${id}'`);
  const [policy] = await json<PolicyRows["policy"]>(db, `select to_jsonb(t) as row from mypoly.policies t where id = '${id}'`);
  return {
    policy: { ...policy!, title },
    categories: await of("policy_categories"),
    conditions: await of("policy_conditions"),
    evidence: await of("condition_evidence"),
  };
}

export async function setupApproval(db: PGlite): Promise<void> {
  await db.exec(`insert into mypoly.policies (id, source_id, external_id, data_origin, title, apply_period_type, source_url, collected_at, verified_at)
    values ('${NEW_POLICY}', 'MOCK-A', '${NEW_POLICY}', 'mock', '[가상] 새 정책', 'always', 'https://example.invalid/new', '2026-12-08', '2026-12-08');
    insert into mypoly.policy_categories (policy_id, category_code, is_primary) values ('${NEW_POLICY}', 'jobs', true);`);
  // 로컬 Supabase에서는 만든 역할로 바꾸려면 따로 받아야 한다.
  if (process.env.SUPABASE_TEST_DB_URL) await db.exec("grant mypoly_editor, mypoly_reviewer, mypoly_publisher to current_user with inherit false, set true");
}
