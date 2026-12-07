// DB 모드 개발 서버. 읽기 전용 계정의 비밀번호를 새로 만들어 환경변수로만 넘긴다. `npm run db:start`가 먼저 필요하다.
// 사용: npm run dev:db -- -p 3200
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { assertNotExposed, readerUrl } from "./local.ts";

assertNotExposed();
const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const child = spawn(process.execPath, [next, "dev", "-H", "127.0.0.1", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, POLICY_REPOSITORY: "db", DATABASE_URL: await readerUrl() },
});
child.on("exit", (code) => process.exit(code ?? 1));
