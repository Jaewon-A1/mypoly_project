// 검수 앱 브라우저 통합 검증 (시험 전용 DB).
import { withTestStack } from "./test-stack.ts";

await withTestStack(["npm run build", "npm run build:admin", "npx playwright test -c playwright.admin.config.ts"]);
