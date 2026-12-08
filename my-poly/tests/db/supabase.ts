// 시험마다 로컬 Supabase에 빈 데이터베이스를 만들어 PGlite와 같은 모양으로 쓴다. 로컬 주소만 허용한다.
// 새 데이터베이스에는 Supabase의 기본 권한(default privileges)이 없다. 그 확인은 local.supabase.test.ts가 한다.
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import pg from "pg";

async function connect(url: string): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: url });
  client.on("error", () => {});
  await client.connect();
  return client;
}

export async function supabaseDb(adminUrl: string): Promise<PGlite> {
  const target = new URL(adminUrl);
  if (!["127.0.0.1", "localhost"].includes(target.hostname)) throw new Error("로컬 데이터베이스만 시험할 수 있다");
  const name = `mypoly_t_${randomUUID().replaceAll("-", "")}`;
  const admin = await connect(adminUrl);
  await admin.query(`create database ${name} template template0`);
  target.pathname = `/${name}`;
  const client = await connect(target.href);
  // 시험이 만드는 역할로도 SET ROLE 할 수 있게 한다.
  await client.query("set createrole_self_grant = 'set'");

  const handle = {
    exec: async (sql: string) => void (await client.query(sql)),
    query: async (sql: string, params?: unknown[]) => client.query(sql, params),
  };
  return {
    ...handle,
    async transaction<T>(work: (tx: typeof handle) => Promise<T>): Promise<T> {
      await client.query("begin");
      try {
        const result = await work(handle);
        await client.query("commit");
        return result;
      } catch (e) {
        await client.query("rollback");
        throw e;
      }
    },
    async close() {
      await client.end();
      await admin.query(`drop database ${name} with (force)`);
      await admin.end();
    },
  } as unknown as PGlite;
}
