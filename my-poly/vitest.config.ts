import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["tests/**/*.test.ts"],
    exclude: ["tests/e2e/**"],
    // 단위 테스트는 외부로 나가지 않는다. 실수로 실제 키가 쓰이지 않게 비운다.
    env: { YOUTH_POLICY_API_KEY: "" },
  },
});
