// KI-51: DB 로그에 무엇이 남는지 가상 식별 문자열로 확인한다. `npm run test:supabase`로 실행한다.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { scramVerifier } from "../../scripts/db/local.ts";
import { container, target } from "../../scripts/db/target.ts";

const OWNER = process.env.SUPABASE_TEST_DB_URL!;
// 로컬 이미지의 슈퍼유저. 로그 설정을 바꿀 수 있는지 시험할 때만 쓴다.
const SUPER = OWNER.replace("//postgres:", "//supabase_admin:");
const PASSWORD = randomBytes(16).toString("hex");
const PLAIN = "mypoly_log_plain";
const QUIET = "mypoly_log_quiet";
const url = (role: string, password = PASSWORD) => `postgresql://${role}:${password}@127.0.0.1:${target.dbPort}/postgres`;
const marker = () => `MARK${randomBytes(8).toString("hex")}`;

async function connect(target: string) {
  const client = new pg.Client({ connectionString: target });
  await client.connect();
  return client;
}

function serverLog(): string {
  const r = spawnSync("docker", ["logs", "--since", "2m", container("db")], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  expect(r.status).toBe(0);
  return r.stdout + r.stderr;
}

/** 로그가 써질 때까지 뒤따르는 표시 오류를 기다린 뒤 돌려준다. */
async function logAfter(client: pg.Client): Promise<string> {
  const end = marker();
  await client.query(`do $$ begin raise warning '${end}'; end $$`);
  for (let i = 0; i < 20; i++) {
    const log = serverLog();
    if (log.includes(end)) return log;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error("로그에서 표시를 찾지 못했다");
}

const linesWith = (log: string, text: string) => log.split("\n").filter((line) => line.includes(text));
const kinds = (log: string, text: string) => linesWith(log, text).map((l) => /(ERROR|DETAIL|STATEMENT|CONTEXT|LOG):/.exec(l)?.[1] ?? "OTHER").sort();
// 이름 없는 정책 구분: name이 null이면 행 전체가 DETAIL에 실린다.
const literal = (m: string) => `insert into mypoly.categories (code, name) values ('${m}', null)`;
const parameterized = "insert into mypoly.categories (code, name) values ($1, null)";
const fail = async (work: Promise<unknown>) => expect(work).rejects.toBeDefined();

let owner: pg.Client;
let superuser: pg.Client;

beforeAll(async () => {
  owner = await connect(OWNER);
  superuser = await connect(SUPER);
  for (const role of [PLAIN, QUIET]) {
    await owner.query(`drop role if exists ${role}`);
    await owner.query(`create role ${role} login password '${scramVerifier(PASSWORD)}'`);
    await owner.query(`grant mypoly_ingest to ${role}`);
  }
  await superuser.query(`alter role ${QUIET} set log_error_verbosity = 'terse'`);
  await superuser.query(`alter role ${QUIET} set log_min_error_statement = 'panic'`);
});
afterAll(async () => {
  for (const role of [PLAIN, QUIET]) await owner.query(`drop role if exists ${role}`);
  await owner.end();
  await superuser.end();
});

test("KI-51 기본 설정, 소유자 계정(RLS 우회): 행 값(DETAIL)과 SQL 문이 남는다", async () => {
  const [a, b] = [marker(), marker()];
  await fail(owner.query(literal(a)));
  await fail(owner.query(parameterized, [b]));
  const log = await logAfter(owner);
  expect(kinds(log, a)).toEqual(["DETAIL", "STATEMENT"]);
  // 매개변수를 써도 행 값은 남는다.
  expect(kinds(log, b)).toEqual(["DETAIL"]);
});

test("KI-51 기본 설정, RLS를 받는 쓰기 역할: 행 값은 빠지고, SQL에 직접 넣은 값만 남는다", async () => {
  const writer = await connect(url(PLAIN));
  const [a, b] = [marker(), marker()];
  await fail(writer.query(literal(a)));
  await fail(writer.query(parameterized, [b]));
  const log = await logAfter(owner);
  expect(kinds(log, a)).toEqual(["STATEMENT"]);
  expect(linesWith(log, b)).toEqual([]);
  await writer.end();
});

test("KI-51 완화 설정: 값과 SQL 문은 남지 않고, 오류와 제약 정보는 남는다", async () => {
  const writer = await connect(url(QUIET));
  const m = marker();
  await fail(writer.query(literal(m)));
  await fail(writer.query(parameterized, [m]));
  const log = await logAfter(owner);
  expect(linesWith(log, m)).toEqual([]);
  expect(log).toContain('null value in column "name" of relation "categories"');
  await writer.end();
});

test("KI-51 남는 한계: 형 변환 오류는 입력값이 오류 문장 자체에 실린다", async () => {
  const writer = await connect(url(QUIET));
  const m = marker();
  await fail(writer.query("select $1::date", [m]));
  expect(kinds(await logAfter(owner), m)).toEqual(["ERROR"]);
  await writer.end();
});

test("KI-51 남는 한계: 형식에 맞는 값도 제약 함수의 오류 문장에 실린다", async () => {
  const writer = await connect(url(QUIET));
  const m = marker();
  await fail(writer.query("insert into mypoly.policy_reviews (policy_id, action, reviewer_role) values ($1, 'approve', 'reviewer-test')", [m]));
  expect(kinds(await logAfter(owner), m)).toEqual(["ERROR"]);
  await writer.end();
});

test("KI-51 접속 풀러의 로그에는 실패한 값이 남지 않는다", async () => {
  const writer = await connect(url(PLAIN).replace(`${PLAIN}:`, `${PLAIN}.pooler-dev:`).replace(`:${target.dbPort}/`, `:${target.poolerPort}/`));
  const m = marker();
  await fail(writer.query(literal(m)));
  await writer.end();
  await logAfter(owner);
  for (const name of [container("pooler"), container("kong"), container("rest")]) {
    const r = spawnSync("docker", ["logs", "--since", "2m", name], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    expect(r.status).toBe(0);
    expect(linesWith(r.stdout + r.stderr, m), name).toEqual([]);
  }
});

test("비밀번호: 평문 DDL은 로그에 남고, SCRAM 검증값을 보내면 원문이 남지 않는다", async () => {
  const plain = marker();
  const hidden = marker();
  await owner.query(`alter role ${PLAIN} password '${plain}'`);
  await owner.query(`alter role ${PLAIN} password '${scramVerifier(hidden)}'`);
  await (await connect(url(PLAIN, hidden))).end();
  const wrong = marker();
  await fail(connect(url(PLAIN, wrong)));
  const log = await logAfter(owner);
  expect(linesWith(log, plain).length).toBeGreaterThan(0);
  expect(linesWith(log, hidden)).toEqual([]);
  expect(linesWith(log, wrong)).toEqual([]);
});

test("로그 설정 권한: Supabase의 postgres 계정이 바꿀 수 있는지", async () => {
  const outcome: Record<string, string> = {};
  for (const [name, value] of [["log_error_verbosity", "terse"], ["log_min_error_statement", "panic"]]) {
    outcome[name!] = await owner.query(`alter role ${PLAIN} set ${name} = '${value}'`).then(() => "가능", (e: { code: string }) => e.code);
  }
  console.log("postgres 계정의 로그 설정 변경:", outcome);
  expect(Object.keys(outcome)).toHaveLength(2);
});
