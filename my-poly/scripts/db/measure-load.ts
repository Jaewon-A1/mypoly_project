// 공개 정책 조회의 동시 부하 측정 (QAC-5). 시험 전용 DB를 새로 만들어 쓴다. 사용: npm run measure:load
import { randomBytes } from "node:crypto";
import pg from "pg";
import { createDbRepository } from "../../src/server/repositories/db.ts";
import { createPgStore, createPool } from "../../src/server/repositories/pg.ts";
import { scramVerifier } from "./local.ts";
import { freshTestStack, stopTestStack, testEnv } from "./test-stack.ts";
import { TARGETS } from "./target.ts";

const ROUNDS = 10;
const CONCURRENT = 100;

await freshTestStack();
try {
  const admin = new pg.Client({ connectionString: testEnv.SUPABASE_TEST_DB_URL });
  await admin.connect();
  const password = randomBytes(12).toString("hex");
  await admin.query(`create role measure_reader login password '${scramVerifier(password)}'; grant mypoly_reader to measure_reader`);
  await admin.end();

  const pool = createPool(`postgresql://measure_reader:${password}@127.0.0.1:${TARGETS.test.dbPort}/postgres`);
  let queries = 0;
  // 접속마다 한 번만 감싸 실행한 SQL 문 수를 센다.
  pool.on("connect", (client) => {
    const run = client.query.bind(client) as (...args: unknown[]) => unknown;
    (client as unknown as { query: (...args: unknown[]) => unknown }).query = (...args) => (queries++, run(...args));
  });
  const repository = createDbRepository(createPgStore(pool), "mock");

  const times: number[] = [];
  let failed = 0;
  const per: string[] = [];
  for (let round = 0; round < ROUNDS; round++) {
    const results = await Promise.all(Array.from({ length: CONCURRENT }, async () => {
      const started = performance.now();
      const result = await repository.load();
      times.push(performance.now() - started);
      return result.status;
    }));
    const bad = results.filter((s) => s !== "ok").length;
    failed += bad;
    per.push(String(bad));
  }
  times.sort((a, b) => a - b);
  const at = (q: number) => Math.round(times[Math.min(times.length - 1, Math.floor(q * times.length))]!);
  console.log(`MEASURE requests=${times.length} failed=${failed} (round별 ${per.join(",")}) sql=${queries} sql/request=${(queries / times.length).toFixed(2)} p50=${at(0.5)}ms p95=${at(0.95)}ms max=${at(1)}ms`);
  await pool.end();
} finally {
  stopTestStack();
}
