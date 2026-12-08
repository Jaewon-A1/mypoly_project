// SUPABASE_TEST_DB_URL이 있으면(실제 PostgreSQL을 바꾸는 시험) 시험 DB인지 확인한다. 아니면 아무것도 하지 않는다.
import { assertTestDatabase } from "../../scripts/db/guard.ts";

export default async function setup(): Promise<void> {
  if (process.env.SUPABASE_TEST_DB_URL !== undefined) await assertTestDatabase(process.env.SUPABASE_TEST_DB_URL);
}
