// 데이터를 바꾸는 시험용: 로컬 Supabase의 mypoly 스키마를 새 데이터베이스에 복제한다.
import { spawnSync } from "node:child_process";
import pg from "pg";
import { container } from "../../scripts/db/target.ts";

const OWNER = () => process.env.SUPABASE_TEST_DB_URL!;
const CONTAINER = container("db");

function docker(args: string[], input?: Buffer): Buffer {
  const r = spawnSync("docker", args, { input, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(r.stderr?.toString() || "docker 실패");
  return r.stdout;
}
export const dumpOf = (database: string): Buffer =>
  docker(["exec", CONTAINER, "pg_dump", "-h", "127.0.0.1", "-U", "postgres", "-Fc", "-n", "mypoly", database]);

export type Clone = {
  url: (user?: string, password?: string) => string;
  connect: (user?: string, password?: string) => Promise<pg.Client>;
  admin: (sql: string) => Promise<pg.QueryResult>;
  close: () => Promise<void>;
};

async function open(url: string): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: url });
  client.on("error", () => {});
  await client.connect();
  return client;
}

/** dump를 주지 않으면 지금의 postgres 데이터베이스를 복제한다. */
export async function cloneDatabase(name: string, dump = dumpOf("postgres")): Promise<Clone> {
  const admin = async (sql: string) => {
    const client = await open(OWNER());
    try {
      return await client.query(sql);
    } finally {
      await client.end();
    }
  };
  await admin(`drop database if exists ${name} with (force)`);
  await admin(`create database ${name} template template0`);
  docker(["exec", "-i", CONTAINER, "pg_restore", "-h", "127.0.0.1", "-U", "postgres", "--exit-on-error", "-d", name], dump);

  const url = (user?: string, password?: string) => {
    const target = new URL(OWNER());
    target.pathname = `/${name}`;
    if (user) [target.username, target.password] = [user, password ?? ""];
    return target.href;
  };
  const clients: pg.Client[] = [];
  return {
    url,
    admin,
    async connect(user, password) {
      const client = await open(url(user, password));
      clients.push(client);
      return client;
    },
    async close() {
      await Promise.all(clients.map((c) => c.end().catch(() => {})));
      await admin(`drop database if exists ${name} with (force)`);
    },
  };
}
