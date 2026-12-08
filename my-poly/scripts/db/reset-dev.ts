// 개발 DB를 지우고 다시 만든다. 직접 검수한 내용이 사라지므로 확인 문구가 필요하고 먼저 백업한다.
// 사용: npm run db:reset-dev -- delete-dev-data
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assertNotExposed, NETWORK, run } from "./local.ts";
import { container, TARGETS } from "./target.ts";

if (process.argv[2] !== "delete-dev-data") {
  console.error("개발 DB의 모든 데이터가 지워집니다. 진행하려면: npm run db:reset-dev -- delete-dev-data");
  process.exit(1);
}
const db = container("db", TARGETS.dev.projectId);
const psql = (sql: string) => execFileSync("docker", ["exec", db, "psql", "-h", "127.0.0.1", "-U", "postgres", "-Atc", sql], { encoding: "utf8" }).trim();
// 실제 데이터가 있는 DB는 확인 문구가 있어도 지우지 않는다.
if (psql("select to_regclass('mypoly.environment') is not null") === "t" && psql("select data_kind from mypoly.environment") === "real") {
  console.error("실제 데이터가 있는 DB는 이 명령으로 지우지 않습니다.");
  process.exit(1);
}
const folder = join(process.env.LOCALAPPDATA ?? process.env.HOME!, "MyPoly", "backup");
mkdirSync(folder, { recursive: true });
const file = join(folder, `dev-${new Date().toISOString().replaceAll(":", "-")}.dump`);
writeFileSync(file, execFileSync("docker", ["exec", db, "pg_dump", "-h", "127.0.0.1", "-U", "postgres", "-Fc", "-n", "mypoly", "postgres"], { maxBuffer: 256 * 1024 * 1024 }));
console.log(`백업: ${file}`);
assertNotExposed();
run(`npx supabase db reset --network-id ${NETWORK}`);
assertNotExposed();
