import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["tests/**/*.test.ts"],
    // DB 접속 주소가 주어지면 시험 DB인지 확인하고 시작한다.
    globalSetup: ["tests/db/target-check.ts"],
    exclude: ["tests/e2e/**"],
    // 단위 테스트는 외부로 나가지 않는다. 실수로 실제 키가 쓰이지 않게 비운다.
    env: { YOUTH_POLICY_API_KEY: "" },
  },
});
