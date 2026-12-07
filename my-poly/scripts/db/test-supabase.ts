// 로컬 Supabase 검증. `npx supabase start`가 필요하고, 로컬 DB를 `db reset`으로 다시 만든다.
import { spawnSync } from "node:child_process";

const env = {
  ...process.env,
  DO_NOT_TRACK: "1",
  SUPABASE_TELEMETRY_DISABLED: "1",
  // Supabase CLI의 로컬 기본값이며 비밀값이 아니다.
  SUPABASE_TEST_DB_URL: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
};
// 명령은 고정 문자열이다.
for (const command of [
  "npx supabase db reset",
  "npx vitest run pglite.test supabase.test --no-file-parallelism --testTimeout=60000 --hookTimeout=60000",
]) {
  const result = spawnSync(command, { shell: true, stdio: "inherit", env });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
