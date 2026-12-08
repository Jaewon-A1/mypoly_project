// 개발 DB의 가상 원문 한 건을 바꿔 재검수 흐름을 직접 확인한다. 사용: npm run demo:source-change -- DEMO1
import pg from "pg";
import { adminUrl, TARGETS } from "./target.ts";

const id = process.argv[2];
if (!id) {
  console.error("사용: npm run demo:source-change -- <정책 ID>");
  process.exit(1);
}
const client = new pg.Client({ connectionString: adminUrl(TARGETS.dev.dbPort) });
await client.connect();
try {
  const { rows } = await client.query("select raw from mypoly.policy_source_records where policy_id = $1", [id]);
  const raw = rows[0]?.raw as Record<string, string> | undefined;
  // 가상 원문만 바꾼다.
  if (!raw?.["안내"]?.startsWith("[가상]")) throw new Error("가상 시연 원문이 있는 정책이 아닙니다.");
  const field = Object.keys(raw).find((k) => k === "지원 대상") ?? Object.keys(raw).find((k) => !["안내", "사업명"].includes(k))!;
  const next = { ...raw, [field]: `${raw[field]} 단, [가상] ${new Date().toISOString().slice(0, 16)} 추가된 예외 조건이 있어요.` };
  await client.query("update mypoly.policy_source_records set raw = $1, content_hash = md5($1::text), last_seen_at = now() where policy_id = $2", [JSON.stringify(next), id]);
  console.log(`${id}의 가상 원문 "${field}"에 문장을 추가했습니다. 검수 화면을 새로 불러 확인하세요.`);
} finally {
  await client.end();
}
