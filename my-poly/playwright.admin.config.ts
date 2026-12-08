// 검수 앱 통합 검증: 로컬 DB, 관리자 앱(127.0.0.1), 공개 앱 DB 모드(localhost). `npm run test:e2e:admin`
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { setPassword } from "./admin/server/credentials.ts";
import { assertTestDatabase } from "./scripts/db/guard.ts";
import { ADMIN_URL, readerUrl } from "./scripts/db/local.ts";
import { loadReviewDemo, reviewerUrl } from "./scripts/db/review.ts";

// 설정은 작업 프로세스마다 다시 읽히므로 계정과 임시 비밀번호는 한 번만 만든다. 저장소에 남기지 않는다.
if (!process.env.MYPOLY_ADMIN_E2E_PASSWORD) {
  await assertTestDatabase(ADMIN_URL);
  await loadReviewDemo();
  process.env.MYPOLY_ADMIN_E2E_PASSWORD = randomBytes(18).toString("base64url");
  process.env.MYPOLY_ADMIN_AUTH_FILE = join(mkdtempSync(join(tmpdir(), "mypoly-admin-e2e-")), "auth.json");
  await setPassword(process.env.MYPOLY_ADMIN_AUTH_FILE, process.env.MYPOLY_ADMIN_E2E_PASSWORD);
  process.env.REVIEW_DATABASE_URL = await reviewerUrl();
  process.env.MYPOLY_E2E_DB_URL = await readerUrl();
}

export default defineConfig({
  testDir: "tests/e2e-admin",
  forbidOnly: true,
  retries: 0,
  // 한 DB를 차례로 바꾸는 업무 흐름이다.
  workers: 1,
  fullyParallel: false,
  timeout: 90_000,
  reporter: [["list"]],
  use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, baseURL: "http://127.0.0.2:3310" },
  // 먼저 `npm run build`와 `npm run build:admin`이 필요하다.
  webServer: [
    {
      command: "node scripts/admin.ts start -p 3310",
      url: "http://127.0.0.2:3310/login",
      reuseExistingServer: false,
      env: { MYPOLY_ADMIN_AUTH_FILE: process.env.MYPOLY_ADMIN_AUTH_FILE!, REVIEW_DATABASE_URL: process.env.REVIEW_DATABASE_URL! },
    },
    {
      command: "npm run start -- -p 3311 -H 127.0.0.1",
      url: "http://127.0.0.1:3311",
      reuseExistingServer: false,
      env: { POLICY_REPOSITORY: "db", DATABASE_URL: process.env.MYPOLY_E2E_DB_URL!, AI_COUNSELING_ENABLED: "" },
    },
  ],
});
