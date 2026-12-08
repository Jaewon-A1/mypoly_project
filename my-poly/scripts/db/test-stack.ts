// 시험 전용 로컬 Supabase를 만들고 초기화한다. 개발 DB의 컨테이너·볼륨은 건드리지 않는다.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { assertTestDatabase } from "./guard.ts";
import { assertNotExposed, NETWORK, run, startStack, supabaseEnv } from "./local.ts";
import { adminUrl, TARGETS, TEST_WORKDIR } from "./target.ts";

const ROOT = resolve(import.meta.dirname, "../..");

/** 시험 DB에만 들어가는 표식. 이것이 없는 DB는 지우지 않는다. */
const MARKER = `
create schema if not exists mypoly_meta;
create table if not exists mypoly_meta.database_purpose (purpose text primary key);
insert into mypoly_meta.database_purpose values ('test') on conflict do nothing;
`;

/** 개발 설정에서 프로젝트 이름과 포트만 바꾼 작업 폴더를 새로 만든다. */
export function writeWorkdir(): void {
  const to = join(ROOT, TEST_WORKDIR, "supabase");
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  let config = readFileSync(join(ROOT, "supabase/config.jsonc"), "utf8");
  const replace = (from: string, next: string) => {
    if (!config.includes(from)) throw new Error(`설정에서 찾지 못함: ${from}`);
    config = config.replace(from, next);
  };
  replace('"project_id": "my-poly",', `"project_id": "${TARGETS.test.projectId}",`);
  replace(`"port": ${TARGETS.dev.apiPort},`, `"port": ${TARGETS.test.apiPort},`);
  replace(`"port": ${TARGETS.dev.dbPort},`, `"port": ${TARGETS.test.dbPort},`);
  replace('"shadow_port": 54320,', '"shadow_port": 54326,');
  replace(`"port": ${TARGETS.dev.poolerPort},`, `"port": ${TARGETS.test.poolerPort},`);
  writeFileSync(join(to, "config.jsonc"), config);
  cpSync(join(ROOT, "supabase/migrations"), join(to, "migrations"), { recursive: true });
  writeFileSync(join(to, "seed.sql"), readFileSync(join(ROOT, "supabase/seed.sql"), "utf8") + MARKER);
}

export const testEnv = { ...supabaseEnv, MYPOLY_DB_TARGET: "test", SUPABASE_TEST_DB_URL: adminUrl(TARGETS.test.dbPort) };

/** 시험 스택을 켜고, 시험 DB임을 확인한 뒤 초기화한다. */
export async function freshTestStack(): Promise<void> {
  writeWorkdir();
  startStack(`--workdir ${TEST_WORKDIR}`);
  await assertTestDatabase(testEnv.SUPABASE_TEST_DB_URL);
  run(`npx supabase db reset --workdir ${TEST_WORKDIR} --network-id ${NETWORK}`, testEnv);
  assertNotExposed();
  await assertTestDatabase(testEnv.SUPABASE_TEST_DB_URL);
}

/** 시험 스택을 내리고 시험 데이터를 버린다. 개발 DB에는 영향이 없다. */
export function stopTestStack(): void {
  run(`npx supabase stop --no-backup --workdir ${TEST_WORKDIR}`, testEnv);
}

/** 시험 명령을 시험 DB에서 실행하고, 실패해도 스택을 내린다. */
export async function withTestStack(commands: string[]): Promise<void> {
  let status = 0;
  try {
    await freshTestStack();
    for (const command of commands) {
      status = spawnSync(command, { shell: true, stdio: "inherit", env: testEnv }).status ?? 1;
      if (status !== 0) break;
    }
  } finally {
    stopTestStack();
  }
  process.exit(status);
}
