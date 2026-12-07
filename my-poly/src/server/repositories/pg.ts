// pg로 공개 뷰를 읽는 PolicyStore. 읽기 전용이며 접속 문자열은 서버에서만 쓴다.
import pg from "pg";
import type { PolicyStore } from "./db.ts";
import type { Snapshot } from "./rows.ts";

const LOCAL_HOSTS = ["127.0.0.1", "localhost", "[::1]"];
const TIMEOUT_MS = 5000;

export function createPool(url: string): pg.Pool {
  const target = new URL(url);
  const local = LOCAL_HOSTS.includes(target.hostname);
  // 접속 문자열의 ssl 설정은 아래 설정을 덮어쓰므로 외부 접속에는 허용하지 않는다.
  if (!local && [...target.searchParams.keys()].some((k) => k.startsWith("ssl"))) {
    throw new Error("외부 데이터베이스 접속 문자열에 ssl 설정을 넣을 수 없다");
  }
  const pool = new pg.Pool({
    connectionString: url,
    ssl: local ? false : { rejectUnauthorized: true },
    max: 5,
    connectionTimeoutMillis: TIMEOUT_MS,
    query_timeout: TIMEOUT_MS,
  });
  // 쉬는 접속이 끊겨도 프로세스를 멈추거나 오류 내용을 기록하지 않는다. 다음 조회가 새로 접속한다.
  pool.on("error", () => {});
  return pool;
}

export function createPgStore(pool: pg.Pool): PolicyStore {
  /** 읽기 역할로, 한 시점의 데이터를 읽는다. */
  async function asReader<T>(work: (view: (name: string) => Promise<unknown[]>) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    let broken = true;
    try {
      await client.query("begin isolation level repeatable read read only");
      await client.query("set local role mypoly_reader");
      // 클라이언트가 포기해도 서버의 질의는 계속 기다리므로, 서버에서 먼저 끊는다. 풀러에서도 통하게 트랜잭션 안에서 정한다.
      await client.query(`set local statement_timeout = ${TIMEOUT_MS - 1000}`);
      const result = await work(async (name) =>
        (await client.query<{ row: unknown }>(`select to_jsonb(t) as row from mypoly.${name} t`)).rows.map((r) => r.row));
      await client.query("commit");
      broken = false;
      return result;
    } finally {
      // 실패한 접속은 풀에 돌려놓지 않는다.
      client.release(broken);
    }
  }
  return {
    dataKind: () => asReader(async (view) => ((await view("environment"))[0] as { data_kind: "mock" | "real" }).data_kind),
    read: () => asReader(async (view) => ({
      sources: await view("published_sources"),
      permissions: await view("published_permissions"),
      policies: await view("published_policies"),
      categories: await view("published_categories"),
      conditions: await view("published_conditions"),
      evidence: await view("published_evidence"),
    }) as unknown as Snapshot),
  };
}
