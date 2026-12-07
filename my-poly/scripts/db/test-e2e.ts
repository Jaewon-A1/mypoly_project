// 실제 DB 모드 브라우저 검증. 로컬 DB를 `db reset`으로 지우고 다시 만든다.
import { NETWORK, assertNotExposed, run } from "./local.ts";

assertNotExposed();
run(`npx supabase db reset --network-id ${NETWORK}`);
assertNotExposed();
run("npm run build", process.env);
run("npx playwright test -c playwright.db.config.ts", process.env);
