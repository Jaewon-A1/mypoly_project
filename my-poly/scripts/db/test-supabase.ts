// 로컬 Supabase 검증. `npm run db:start`가 필요하고, 로컬 DB를 `db reset`으로 지우고 다시 만든다.
import { ADMIN_URL, NETWORK, assertNotExposed, run, supabaseEnv } from "./local.ts";

const env = { ...supabaseEnv, SUPABASE_TEST_DB_URL: ADMIN_URL };
assertNotExposed();
// reset은 컨테이너를 다시 만들므로 같은 네트워크를 지정한다.
run(`npx supabase db reset --network-id ${NETWORK}`, env);
assertNotExposed();
run("npx vitest run pglite.test supabase.test --no-file-parallelism --testTimeout=60000 --hookTimeout=60000", env);
