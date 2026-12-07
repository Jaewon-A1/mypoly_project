// 핵심 화면 캡처(개발 확인용). 결과는 screenshots/에 만들며 Git에 넣지 않는다. 먼저 `npm run build`.
import base from "./playwright.config.ts";
import { defineConfig } from "@playwright/test";

export default defineConfig({
  ...base,
  testDir: "tests/screens",
  outputDir: "test-results/screens",
  projects: base.projects!.filter((p) => p.name !== "counseling-off"),
});
