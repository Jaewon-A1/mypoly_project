// 지우거나 바꾸는 작업 전에 대상이 정말 시험 DB인지 확인한다. 환경변수 이름만 믿지 않고
// 접속 주소, 그 포트를 연 컨테이너, DB 안의 표식을 모두 본다. 하나라도 확인하지 못하면 중단한다.
import { execFileSync } from "node:child_process";
import pg from "pg";
import { container, TARGETS } from "./target.ts";

export type Facts = {
  url: string;
  /** 시험 DB 컨테이너가 5432를 연 호스트 포트. 컨테이너가 없으면 null */
  containerPort: number | null;
  /** mypoly_meta.database_purpose의 값. 표식이 없으면 null */
  purpose: string | null;
  hasSchema: boolean;
  dataKind: string | null;
};

/** 거절 이유. 시험 DB로 확인되면 null */
export function refusal(facts: Facts): string | null {
  let target: URL;
  try {
    target = new URL(facts.url);
  } catch {
    return "접속 문자열이 없거나 형식이 아님";
  }
  if (target.hostname !== "127.0.0.1") return "로컬(127.0.0.1) DB가 아님";
  if (Number(target.port) !== TARGETS.test.dbPort) return "시험 DB의 포트가 아님";
  if (facts.containerPort !== TARGETS.test.dbPort) return "그 포트를 연 것이 시험 DB 컨테이너가 아님";
  if (facts.dataKind === "real") return "실제 데이터가 있는 DB";
  // 갓 만든 빈 DB는 허용한다. 스키마가 있는데 표식이 없으면 무엇인지 알 수 없다.
  if (facts.hasSchema && facts.purpose !== "test") return "시험 DB 표식이 없음";
  if (facts.purpose !== null && facts.purpose !== "test") return "시험 DB 표식이 아님";
  return null;
}

function publishedPort(): number | null {
  try {
    const line = execFileSync("docker", ["port", container("db", TARGETS.test.projectId), "5432/tcp"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return Number(line.trim().split("\n")[0]!.split(":").at(-1));
  } catch {
    return null;
  }
}

export async function inspect(url: string): Promise<Facts> {
  const facts: Facts = { url, containerPort: publishedPort(), purpose: null, hasSchema: false, dataKind: null };
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    const one = async (sql: string) => (await client.query(sql)).rows[0] as Record<string, string | null> | undefined;
    const found = await one("select to_regclass('mypoly_meta.database_purpose')::text as marker, to_regclass('mypoly.environment')::text as environment");
    facts.hasSchema = (await one("select 1 as x from pg_namespace where nspname = 'mypoly'")) !== undefined;
    if (found?.marker) facts.purpose = (await one("select purpose from mypoly_meta.database_purpose"))?.purpose ?? null;
    if (found?.environment) facts.dataKind = (await one("select data_kind from mypoly.environment"))?.data_kind ?? null;
  } finally {
    await client.end();
  }
  return facts;
}

export async function assertTestDatabase(url: string | undefined): Promise<void> {
  // 접속하기 전에 주소부터 본다. 다른 곳에는 접속하지 않는다.
  const early = refusal({ url: url ?? "", containerPort: TARGETS.test.dbPort, purpose: null, hasSchema: false, dataKind: null });
  const reason = early ?? refusal(await inspect(url!));
  if (reason) throw new Error(`시험 DB가 아니어서 중단합니다: ${reason}`);
}
