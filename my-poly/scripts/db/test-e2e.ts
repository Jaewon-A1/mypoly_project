// 실제 DB 모드 브라우저 검증 (시험 전용 DB).
import { withTestStack } from "./test-stack.ts";

await withTestStack(["npm run build", "npx playwright test -c playwright.db.config.ts"]);
