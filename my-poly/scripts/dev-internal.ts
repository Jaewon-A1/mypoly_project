// 내부 체험용 개발 서버: 가상 AI 상담을 켠다. 공개 환경에서 쓰지 않는다.
// 사용: npm run dev:internal -- -p 3200
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const child = spawn(process.execPath, [next, "dev", "-H", "127.0.0.1", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, AI_COUNSELING_ENABLED: "true", APP_ENV: "internal" },
});
child.on("exit", (code) => process.exit(code ?? 1));
