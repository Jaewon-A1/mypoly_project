// 동시성, 연결 풀·시간 제한, 백업·복구 (가상 데이터, 로컬 Supabase). `npm run test:supabase`로 실행한다.
import { spawnSync } from "node:child_process";
import pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { readerUrl } from "../../scripts/db/local.ts";
import { createDbRepository } from "../../src/server/repositories/db.ts";
import { createPgStore, createPool } from "../../src/server/repositories/pg.ts";

const OWNER = process.env.SUPABASE_TEST_DB_URL!;
const CONTAINER = "supabase_db_my-poly";
// 데이터를 바꾸는 시험이므로 다른 시험과 나누어, 복제한 데이터베이스에서 실행한다.
const WORK = "mypoly_ops_check";
const RESTORED = "mypoly_restore_check";
const urlOf = (database: string) => Object.assign(new URL(OWNER), { pathname: `/${database}` }).href;

function docker(args: string[], input?: Buffer): Buffer {
  const r = spawnSync("docker", args, { input, maxBuffer: 64 * 1024 * 1024 });
  expect(r.status, r.stderr?.toString()).toBe(0);
  return r.stdout;
}
const dumpOf = (database: string) => docker(["exec", CONTAINER, "pg_dump", "-h", "127.0.0.1", "-U", "postgres", "-Fc", "-n", "mypoly", database]);
async function restoreInto(database: string, dump: Buffer) {
  await admin.query(`drop database if exists ${database} with (force)`);
  await admin.query(`create database ${database} template template0`);
  docker(["exec", "-i", CONTAINER, "pg_restore", "-h", "127.0.0.1", "-U", "postgres", "--exit-on-error", "-d", database], dump);
}
const pools: pg.Pool[] = [];
const clients: pg.Client[] = [];

async function connect(url = urlOf(WORK)) {
  const client = new pg.Client({ connectionString: url });
  client.on("error", () => {});
  await client.connect();
  clients.push(client);
  return client;
}
// 저장소는 앱과 같은 읽기 계정으로 접속한다.
let reader = "";
function repository(database = WORK) {
  const pool = createPool(Object.assign(new URL(reader), { pathname: `/${database}` }).href);
  pools.push(pool);
  return createDbRepository(createPgStore(pool), "mock");
}
let admin: pg.Client;
let owner: pg.Client;
let policyId: string;
const one = async <T>(sql: string, values: unknown[] = [], client = owner) => (await client.query(sql, values)).rows[0] as T;

beforeAll(async () => {
  admin = await connect(OWNER);
  await restoreInto(WORK, dumpOf("postgres"));
  owner = await connect();
  reader = await readerUrl();
  policyId = (await one<{ id: string }>(`select p.id from mypoly.published_policies p
    join mypoly.policy_conditions c on c.policy_id = p.id and c.node_type = 'condition' order by p.id limit 1`)).id;
});
afterAll(async () => {
  await Promise.all(pools.map((p) => p.end()));
  await Promise.all(clients.filter((c) => c !== admin).map((c) => c.end()));
  for (const database of [WORK, RESTORED]) await admin.query(`drop database if exists ${database} with (force)`);
  await admin.end();
});

test("동시 쓰기: 같은 정책을 20개 접속이 고쳐도 모두 반영되고 이력이 20건 남는다", async () => {
  const writers = await Promise.all(Array.from({ length: 20 }, () => connect()));
  const count = async () => (await one<{ n: number }>("select count(*)::int as n from mypoly.policy_change_log where policy_id = $1 and table_name = 'policies'", [policyId])).n;
  const [before, round] = [await count(), (await one<{ r: number }>("select coalesce(round, 0) as r from mypoly.policies where id = $1", [policyId])).r];
  await Promise.all(writers.map((w) => w.query("update mypoly.policies set round = coalesce(round, 0) + 1 where id = $1", [policyId])));
  expect((await one<{ r: number }>("select round as r from mypoly.policies where id = $1", [policyId])).r).toBe(round + 20);
  expect(await count()).toBe(before + 20);
});

test("동시 수정: updated_at을 조건에 넣으면 먼저 읽은 두 검수자 중 한 명만 저장된다", async () => {
  const [a, b] = [await connect(), await connect()];
  // 밀리초 아래 자리가 잘리지 않게 문자열로 주고받는다.
  const { seen } = await one<{ seen: string }>("select updated_at::text as seen from mypoly.policies where id = $1", [policyId]);
  const save = (c: pg.Client, note: string) =>
    c.query("update mypoly.policies set review_reason = $1 where id = $2 and updated_at = $3::timestamptz", [note, policyId, seen]);
  const results = await Promise.all([save(a, "가상 검수 A"), save(b, "가상 검수 B")]);
  expect(results.map((r) => r.rowCount).sort()).toEqual([0, 1]);
});

const belowLevel4 = async () => (await one<{ n: number }>(`select count(*)::int as n from mypoly.policies p join mypoly.policy_conditions c on c.policy_id = p.id
  where p.id = $1 and p.eligibility_completeness = 'complete' and c.node_type = 'condition' and c.verification_level < 4`, [policyId])).n;

async function completeWhileLowering(checkBeforeCommit: boolean) {
  const [a, b] = [await connect(), await connect()];
  await owner.query("update mypoly.policies set eligibility_completeness = 'unknown', review_status = 'done' where id = $1", [policyId]);
  await owner.query("update mypoly.policy_conditions set verification_level = 4 where policy_id = $1 and node_type = 'condition'", [policyId]);
  await a.query("begin");
  await b.query("begin");
  await a.query("update mypoly.policies set eligibility_completeness = 'complete' where id = $1", [policyId]);
  await b.query("update mypoly.policy_conditions set verification_level = 3 where policy_id = $1 and node_type = 'condition'", [policyId]);
  // 커밋 때 돌 지연 검사를 상대가 커밋하기 전에 실행시킨다. 두 커밋이 겹치는 순간과 같다.
  if (checkBeforeCommit) for (const c of [a, b]) await c.query("set constraints all immediate");
  await a.query("commit");
  return b.query("commit");
}

test("동시 확정·하향: 커밋이 차례로 일어나면 제약이 나중 것을 거절한다", async () => {
  await expect(completeWhileLowering(false)).rejects.toThrow("below level 4");
  expect(await belowLevel4()).toBe(0);
});

test("KI-52: 두 커밋의 검사가 겹치면 완전 확정 정책에 L4 미만 조건이 남는다", async () => {
  await completeWhileLowering(true);
  // 고치면 아래 기대값을 0으로 바꾼다 (docs/known-issues.md).
  expect(await belowLevel4()).toBeGreaterThan(0);
  const result = await repository().load();
  console.log("KI-52 상태에서의 조회:", result.status, "대상 정책 노출:", result.policies.some((p) => p.sourceRefs.length > 0 && p.id === policyId));
  expect(result.status).not.toBe("unavailable");
  await owner.query("update mypoly.policy_conditions set verification_level = 4 where policy_id = $1 and node_type = 'condition'", [policyId]);
});

test("연결 풀: 접속 5개 제한에서 동시 조회 100건이 모두 성공한다", async () => {
  const repo = repository();
  const results = await Promise.all(Array.from({ length: 100 }, () => repo.load()));
  expect(results.filter((r) => r.status === "ok")).toHaveLength(100);
}, 60_000);

test("시간 제한: 잠금 중 동시 조회는 모두 사용 불가가 되고, 서버에 대기 질의가 남지 않는다", async () => {
  const repo = repository();
  const locker = await connect();
  await locker.query("begin; lock table mypoly.policies in access exclusive mode");
  try {
    const started = Date.now();
    const results = await Promise.all(Array.from({ length: 12 }, () => repo.load()));
    expect(results.map((r) => r.status)).toEqual(Array(12).fill("unavailable"));
    expect(Date.now() - started).toBeLessThan(20_000);
    await new Promise((done) => setTimeout(done, 1500));
    const { n } = await one<{ n: number }>("select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock' and datname = current_database()");
    expect(n).toBe(0);
  } finally {
    await locker.query("rollback");
  }
  expect((await repo.load()).status).toBe("ok");
}, 60_000);

test("백업·복구: 덤프를 새 데이터베이스에 복구하면 내용이 같고, 백업 뒤의 권한 철회는 다시 적용해야 한다", async () => {
  const tables = (await owner.query("select tablename from pg_tables where schemaname = 'mypoly' order by 1")).rows.map((r) => r.tablename as string);
  const fingerprint = async (client: pg.Client) => Object.fromEntries(await Promise.all(tables.map(async (t) =>
    [t, (await one<{ f: string }>(`select count(*) || ':' || md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as f from mypoly.${t} x`, [], client)).f])));
  const original = await fingerprint(owner);
  const dump = dumpOf(WORK);

  await owner.query("update mypoly.source_permissions set status = 'forbidden' where source_id = 'MOCK-B' and permission = 'publish'");
  await restoreInto(RESTORED, dump);
  const restored = await connect(urlOf(RESTORED));
  expect(await fingerprint(restored)).toEqual(original);
  const repo = repository(RESTORED);
  const sources = async () => (await repo.load()).policies.flatMap((p) => p.sourceRefs.map((r) => r.sourceId));
  // 백업 시점의 허용 상태로 되돌아간다.
  expect(await sources()).toContain("MOCK-B");
  await restored.query("update mypoly.source_permissions set status = 'forbidden' where source_id = 'MOCK-B' and permission = 'publish'");
  expect(await sources()).not.toContain("MOCK-B");
}, 120_000);
