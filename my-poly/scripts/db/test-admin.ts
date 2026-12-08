// 검수 앱 브라우저 통합 검증. 로컬 DB를 `db reset`으로 지우고 다시 만든다.
import { NETWORK, assertNotExposed, run } from "./local.ts";

assertNotExposed();
run(`npx supabase db reset --network-id ${NETWORK}`);
assertNotExposed();
run("npm run build", process.env);
run("npm run build:admin", process.env);
run("npx playwright test -c playwright.admin.config.ts", process.env);
