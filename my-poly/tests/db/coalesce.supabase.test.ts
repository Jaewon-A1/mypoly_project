// QAC-2와, 병합을 거치지 않는 풀·풀러 동시성 (실제 PostgreSQL). `npm run test:supabase`
import { randomBytes } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { readerUrl, scramVerifier } from "../../scripts/db/local.ts";
import { target } from "../../scripts/db/target.ts";
import { createDbRepository } from "../../src/server/repositories/db.ts";
import { createPgStore, createPool } from "../../src/server/repositories/pg.ts";
import { type Clone, cloneDatabase } from "./clone.ts";

let db: Clone;
let owner: pg.Client;
let reader: string;
const pools: pg.Pool[] = [];
const pool = (url = reader) => {
  const created = createPool(url);
  pools.push(created);
  return created;
};

beforeAll(async () => {
  db = await cloneDatabase("mypoly_coalesce_check");
  owner = await db.connect();
  const url = new URL(await readerUrl());
  url.pathname = "/mypoly_coalesce_check";
  reader = url.href;
});
afterAll(async () => {
  await Promise.all(pools.map((p) => p.end()));
  await db.close();
});

/** 읽는 중인 접속이 잠금을 기다릴 때까지 */
async function untilWaiting() {
  for (let i = 0; i < 200; i++) {
    const { rows } = await owner.query("select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'");
    if (rows.length) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("읽기가 대기하지 않음");
}

test.each([
  ["권한 철회", "update mypoly.source_permissions set status = 'forbidden' where source_id = 'MOCK-B' and permission = 'publish'",
    "update mypoly.source_permissions set status = 'allowed' where source_id = 'MOCK-B' and permission = 'publish'"],
  ["게시 중단", "update mypoly.policies set publish_state = 'withdrawn' where source_id = 'MOCK-B'",
    "update mypoly.policies set publish_state = 'published' where source_id = 'MOCK-B'"],
])("QAC-2 읽는 중에 커밋된 %s는, 그 뒤에 도착한 요청에 반영된다", async (_name, stop, restore) => {
  const repository = createDbRepository(createPgStore(pool()), "mock");
  const sources = (r: Awaited<ReturnType<typeof repository.load>>) => new Set(r.policies.flatMap((p) => p.sourceRefs.map((s) => s.sourceId)));
  const blocker = await db.connect();
  // 분야 뷰를 읽는 지점에서 첫 읽기를 멈춰 둔다. 그 읽기의 시점은 철회 전이다.
  await blocker.query("begin; lock table mypoly.policy_categories in access exclusive mode");
  const first = repository.load();
  await untilWaiting();
  await owner.query(stop);
  const second = repository.load();
  await blocker.query("rollback");
  try {
    expect(sources(await first)).toContain("MOCK-B");
    expect((await second).status).toBe("ok");
    expect(sources(await second)).not.toContain("MOCK-B");
  } finally {
    await owner.query(restore);
  }
});

test("접속 5개 풀에서 병합 없이 20건을 동시에 읽어도 모두 같다", async () => {
  const store = createPgStore(pool());
  const results = await Promise.all(Array.from({ length: 20 }, () => store.read()));
  expect(new Set(results.map((r) => r.policies.length)).size).toBe(1);
  expect(results[0]!.policies.length).toBeGreaterThan(0);
});

test("트랜잭션 모드 풀러로 병합 없이 20건을 동시에 읽는다", async () => {
  // 풀러는 비밀번호를 기억하므로 다른 시험과 나눠 쓰지 않는 계정을 만든다.
  const login = `mypoly_pooler_${randomBytes(4).toString("hex")}`;
  const password = randomBytes(12).toString("hex");
  await db.admin(`create role ${login} login password '${scramVerifier(password)}'; grant mypoly_reader to ${login}`);
  try {
    // 풀러는 기본 데이터베이스에만 붙는다.
    const store = createPgStore(pool(`postgresql://${login}.pooler-dev:${password}@127.0.0.1:${target.poolerPort}/postgres`));
    const results = await Promise.all(Array.from({ length: 20 }, () => store.read()));
    expect(new Set(results.map((r) => r.policies.length)).size).toBe(1);
    expect(results[0]!.policies.length).toBeGreaterThan(0);
  } finally {
    await db.admin(`select pg_terminate_backend(pid) from pg_stat_activity where usename = '${login}'; drop role ${login}`).catch(() => {});
  }
});

test("잠금 중 병합 없는 동시 읽기 12건은 모두 실패하고, 서버에 대기 질의가 남지 않는다", async () => {
  const store = createPgStore(pool());
  const blocker = await db.connect();
  await blocker.query("begin; lock table mypoly.policies in access exclusive mode");
  try {
    const results = await Promise.allSettled(Array.from({ length: 12 }, () => store.read()));
    expect(results.every((r) => r.status === "rejected")).toBe(true);
    await new Promise((r) => setTimeout(r, 1500));
    const { rows } = await owner.query("select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'");
    expect(rows).toHaveLength(0);
  } finally {
    await blocker.query("rollback");
  }
}, 60_000);
