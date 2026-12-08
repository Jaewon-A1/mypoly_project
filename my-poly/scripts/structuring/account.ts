// 구조화 작업의 DB 계정. 스스로는 권한이 없고 트랜잭션에서 수집 역할로만 바꾼다. 비밀번호는 저장하지 않는다.
import pg from "pg";
import { scramVerifier } from "../db/local.ts";

export const PIPELINE_LOGIN = "mypoly_pipeline_app";

export async function pipelineUrl(adminUrl: string, password: string): Promise<string> {
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    const { rowCount } = await admin.query("select 1 from pg_roles where rolname = $1", [PIPELINE_LOGIN]);
    await admin.query(`${rowCount ? "alter" : "create"} role ${PIPELINE_LOGIN} login noinherit password '${scramVerifier(password)}'`);
    await admin.query(`grant mypoly_ingest to ${PIPELINE_LOGIN} with inherit false, set true`);
  } finally {
    await admin.end();
  }
  const url = new URL(adminUrl);
  [url.username, url.password] = [PIPELINE_LOGIN, password];
  return url.href;
}
