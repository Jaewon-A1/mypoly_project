import { defineConfig, devices } from "@playwright/test";
import { e2eWorkers } from "./scripts/e2e-workers.ts";

const port = 3100;
/** 설정을 주지 않은 서버. 공개 환경의 기본값(상담 꺼짐)을 확인한다. */
const offPort = 3101;

export default defineConfig({
  testDir: "tests/e2e",
  forbidOnly: true,
  retries: 0,
  workers: e2eWorkers(),
  reporter: [["list"]],
  use: { baseURL: `http://127.0.0.1:${port}` },
  projects: [
    { name: "mobile-360", testIgnore: /flag-off/, use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 740 } } },
    { name: "tablet-768", testIgnore: /flag-off/, use: { ...devices["Desktop Chrome"], viewport: { width: 768, height: 1024 } } },
    { name: "desktop-1280", testIgnore: /flag-off/, use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    {
      name: "counseling-off",
      testMatch: /flag-off/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 740 }, baseURL: `http://127.0.0.1:${offPort}` },
    },
  ],
  // 먼저 `npm run build`가 필요하다.
  webServer: [
    {
      command: `npm run start -- -p ${port}`,
      url: `http://127.0.0.1:${port}`,
      reuseExistingServer: false,
      env: { AI_COUNSELING_ENABLED: "true", APP_ENV: "internal" },
    },
    {
      command: `npm run start -- -p ${offPort}`,
      url: `http://127.0.0.1:${offPort}`,
      reuseExistingServer: false,
      env: { AI_COUNSELING_ENABLED: "", APP_ENV: "" },
    },
  ],
});
