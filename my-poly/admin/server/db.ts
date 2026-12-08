// 검수 앱의 DB 접속. 서버에서만 쓴다. 로그인 계정은 아무 권한이 없고, 트랜잭션마다 필요한 역할로 바꾼다.
import pg from "pg";

export type Role = "mypoly_editor" | "mypoly_reviewer" | "mypoly_publisher";
export type Query = <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>;
export const ACTOR = "reviewer-01";

const globalPool = globalThis as { mypolyReviewPool?: pg.Pool };

function pool(): pg.Pool {
  const url = process.env.REVIEW_DATABASE_URL;
  if (!url) throw new Error("REVIEW_DATABASE_URL이 없음");
  // 지금 단계에서는 로컬 DB만 허용한다.
  if (!["127.0.0.1", "localhost"].includes(new URL(url).hostname)) throw new Error("검수 앱은 로컬 DB만 쓴다");
  if (!globalPool.mypolyReviewPool) {
    globalPool.mypolyReviewPool = new pg.Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 5000, query_timeout: 8000 });
    // 쉬는 접속이 끊겨도 프로세스를 멈추거나 내용을 기록하지 않는다.
    globalPool.mypolyReviewPool.on("error", () => {});
  }
  return globalPool.mypolyReviewPool;
}

/** 한 트랜잭션을 지정한 역할로 실행한다. 읽기는 한 시점의 데이터를 본다. */
export async function asRole<T>(role: Role, work: (query: Query) => Promise<T>, write = false): Promise<T> {
  const client = await pool().connect();
  let broken = true;
  try {
    await client.query(write ? "begin isolation level read committed" : "begin isolation level repeatable read read only");
    await client.query(`set local role ${role}`);
    await client.query("set local statement_timeout = 6000");
    await client.query("set local lock_timeout = 3000");
    const result = await work(async <R>(sql: string, params?: unknown[]) => (await client.query(sql, params)).rows as R[]);
    await client.query("commit");
    broken = false;
    return result;
  } finally {
    client.release(broken);
  }
}
