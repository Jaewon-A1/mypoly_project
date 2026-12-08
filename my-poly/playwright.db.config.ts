// 실제 DB 모드 브라우저 검증. `npm run db:start` 뒤 `npm run test:e2e:db`. 로컬 DB를 초기화한다.
import { defineConfig, devices } from "@playwright/test";
import { e2eWorkers } from "./scripts/e2e-workers.ts";
import { assertTestDatabase } from "./scripts/db/guard.ts";
import { ADMIN_URL, readerUrl } from "./scripts/db/local.ts";

const port = 3102;
// 설정은 작업 프로세스마다 다시 읽히므로 읽기 계정 비밀번호는 한 번만 만든다. 파일에 저장하지 않는다.
if (!process.env.MYPOLY_E2E_DB_URL) {
  await assertTestDatabase(ADMIN_URL);
  process.env.MYPOLY_E2E_DB_URL = await readerUrl();
}

// DB 모드에서는 AI 상담이 항상 꺼진다 (src/server/features.ts). 상담 입력창이 필요한 시험만 뺀다. Mock 모드 E2E에서는 모두 실행한다.
const NEEDS_COUNSELING = /AC-01-1 AC-01-2|AC-10-8|UC-01-1|상담 동의 창|키보드만으로 상담을|상담 화면에/;

const viewport = (name: string, width: number, height: number) =>
  ({ name, testMatch: /e2e[\\/](?!flag-off|counsel\.).*\.spec\.ts$/, grepInvert: NEEDS_COUNSELING, use:{ ...devices["Desktop Chrome"], viewport: { width, height } } });

export default defineConfig({
  testDir: "tests",
  forbidOnly: true,
  retries: 0,
  workers: e2eWorkers(),
  reporter: [["list"]],
  use: { baseURL: `http://127.0.0.1:${port}` },
  projects: [
    viewport("db-mobile-360", 360, 740),
    viewport("db-tablet-768", 768, 1024),
    viewport("db-desktop-1280", 1280, 800),
    // DB를 바꾸고 멈추는 시험은 화면 시험이 끝난 뒤 하나씩 실행한다.
    {
      name: "db-outage",
      testMatch: /e2e-db[\\/].*\.spec\.ts$/,
      dependencies: ["db-mobile-360", "db-tablet-768", "db-desktop-1280"],
      fullyParallel: false,
      use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 740 } },
    },
  ],
  // 먼저 `npm run build`가 필요하다.
  webServer: {
    command: `npm run start -- -p ${port} -H 127.0.0.1`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    env: { AI_COUNSELING_ENABLED: "true", APP_ENV: "internal", POLICY_REPOSITORY: "db", DATABASE_URL: process.env.MYPOLY_E2E_DB_URL },
  },
});
