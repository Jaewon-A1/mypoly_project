// 로컬 Supabase에서만 확인할 수 있는 것 (docs/db-verification.md 2절). `npm run test:supabase`로 실행한다.
import { execSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createMockAdapters, createMockRegistry } from "../../data/mock/index.ts";
import { READER, readerUrl } from "../../scripts/db/local.ts";
import { target, TEST_WORKDIR } from "../../scripts/db/target.ts";
import { createDbRepository } from "../../src/server/repositories/db.ts";
import { createMockRepository } from "../../src/server/repositories/mock.ts";
import { createPgStore, createPool } from "../../src/server/repositories/pg.ts";

const ADMIN = process.env.SUPABASE_TEST_DB_URL!;
// 로컬 시험 전용 읽기 계정. 비밀번호는 실행마다 새로 만들고 저장하지 않는다.
const LOGIN = READER;
let DIRECT = "";
let POOLER = "";

const admin = new pg.Client({ connectionString: ADMIN });
const pools: pg.Pool[] = [];
const repository = (url: string) => {
  const pool = createPool(url);
  pools.push(pool);
  return createDbRepository(createPgStore(pool), "mock");
};
const expected = () => createMockRepository(createMockAdapters(), createMockRegistry()).load().policies;
const UNAVAILABLE = { status: "unavailable", policies: [] };

beforeAll(async () => {
  await admin.connect();
  DIRECT = await readerUrl();
  POOLER = DIRECT.replace(`${LOGIN}:`, `${LOGIN}.pooler-dev:`).replace(`:${target.dbPort}/`, `:${target.poolerPort}/`);
});
afterAll(async () => {
  await Promise.all(pools.map((p) => p.end()));
  await admin.end();
});

test("S-1·2: CLI가 PostgreSQL 17에 Migration과 Seed를 적용했다", async () => {
  const { rows } = await admin.query("select current_setting('server_version_num')::int as v, (select count(*)::int from mypoly.policies) as n");
  expect(Math.floor(rows[0].v / 10000)).toBe(17);
  expect(rows[0].n).toBe(51);
});

test("S-4: anon·authenticated·service_role은 mypoly에 아무 권한이 없다", async () => {
  const { rows } = await admin.query(`
    select r.role, has_schema_privilege(r.role, 'mypoly', 'usage') as usage,
      (select count(*)::int from information_schema.role_table_grants g where g.table_schema = 'mypoly' and g.grantee = r.role) as grants
    from unnest(array['anon', 'authenticated', 'service_role']) as r(role)`);
  expect(rows.map((r) => [r.usage, r.grants])).toEqual([[false, 0], [false, 0], [false, 0]]);
});

test("S-5·S-6: Data API는 anon·authenticated·service_role로도 mypoly를 내주지 않는다", async () => {
  const status = JSON.parse(execSync(`npx supabase status -o json --workdir ${TEST_WORKDIR}`, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })) as Record<string, string>;
  // Auth를 쓰지 않으므로 로그인 사용자 토큰은 로컬 서명 비밀로 만든다.
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const body = `${part({ alg: "HS256", typ: "JWT" })}.${part({ role: "authenticated", sub: randomUUID(), exp: Math.floor(Date.now() / 1000) + 300 })}`;
  const userToken = `${body}.${createHmac("sha256", status.JWT_SECRET!).update(body).digest("base64url")}`;
  for (const [apikey, token] of [[status.ANON_KEY, status.ANON_KEY], [status.ANON_KEY, userToken], [status.SERVICE_ROLE_KEY, status.SERVICE_ROLE_KEY]]) {
    expect(typeof apikey).toBe("string");
    const headers = { apikey: apikey!, authorization: `Bearer ${token}` };
    for (const path of ["policies", "published_policies"]) {
      const asked = await fetch(`${status.REST_URL}/${path}`, { headers: { ...headers, "accept-profile": "mypoly" } });
      expect([asked.status, ((await asked.json()) as { code: string }).code]).toEqual([406, "PGRST106"]);
      const plain = await fetch(`${status.REST_URL}/${path}`, { headers });
      expect(plain.status).toBe(404);
    }
  }
});

test("S-7: 읽기 로그인 계정은 공개 뷰만 읽고, 원본 테이블·쓰기·역할 상승은 거절된다", async () => {
  const client = new pg.Client({ connectionString: DIRECT });
  await client.connect();
  try {
    expect((await client.query("select count(*)::int as n from mypoly.published_policies")).rows[0].n).toBeGreaterThan(0);
    await client.query("reset role");
    for (const sql of [
      "select * from mypoly.policies",
      "update mypoly.source_permissions set status = 'allowed'",
      "delete from mypoly.published_policies",
      "set role mypoly_ingest",
      "set role postgres",
      "set role service_role",
    ]) await expect(client.query(sql), sql).rejects.toMatchObject({ code: "42501" });
  } finally {
    await client.end();
  }
});

describe("pg 저장소", () => {
  test("직접 접속으로 읽은 정책이 Mock 저장소와 같다", async () => {
    const result = await repository(DIRECT).load();
    expect(result.status).toBe("ok");
    expect(result.policies).toEqual(expected());
  });

  test("S-8: 트랜잭션 모드 풀러로 동시에 읽어도 같다", async () => {
    const repo = repository(POOLER);
    const results = await Promise.all(Array.from({ length: 20 }, () => repo.load()));
    expect(results.map((r) => r.status)).toEqual(Array(20).fill("ok"));
    expect(results.at(-1)!.policies).toEqual(expected());
  });

  test("권한 철회는 다음 조회에 바로 반영된다", async () => {
    const repo = repository(DIRECT);
    const set = (status: string) => admin.query(`update mypoly.source_permissions set status = '${status}' where source_id = 'MOCK-B' and permission = 'publish'`);
    await set("forbidden");
    try {
      const ids = (await repo.load()).policies.flatMap((p) => p.sourceRefs.map((r) => r.sourceId));
      expect(ids.length).toBeGreaterThan(0);
      expect(ids).not.toContain("MOCK-B");
    } finally {
      await set("allowed");
    }
    expect((await repo.load()).policies).toEqual(expected());
  });

  test("접속 실패(틀린 비밀번호, 닫힌 포트)는 사용 불가이며 Mock으로 대신하지 않는다", async () => {
    expect(await repository(DIRECT.replace(new URL(DIRECT).password, "wrong")).load()).toEqual(UNAVAILABLE);
    expect(await repository(DIRECT.replace(String(target.dbPort), "1")).load()).toEqual(UNAVAILABLE);
  });

  test("서버가 접속을 끊어도 다음 조회는 회복한다", async () => {
    const repo = repository(DIRECT);
    expect((await repo.load()).status).toBe("ok");
    await admin.query(`select pg_terminate_backend(pid) from pg_stat_activity where usename = '${LOGIN}'`);
    await new Promise((done) => setTimeout(done, 200));
    expect((await repo.load()).status).toBe("ok");
  });

  test("응답 없는 잠금은 시간 제한 뒤 사용 불가", async () => {
    const repo = repository(DIRECT);
    await admin.query("begin; lock table mypoly.policies in access exclusive mode");
    try {
      expect(await repo.load()).toEqual(UNAVAILABLE);
    } finally {
      await admin.query("rollback");
    }
    expect((await repo.load()).status).toBe("ok");
  });

  test("외부 주소의 접속 문자열로 TLS 검증을 끌 수 없다", () => {
    expect(() => createPool("postgresql://u:p@db.example.com/postgres?sslmode=disable")).toThrow("ssl");
  });
});
