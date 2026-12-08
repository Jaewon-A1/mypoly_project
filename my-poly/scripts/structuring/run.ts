// 가상 원문 파일을 개발 DB의 검수 대기 초안으로 만든다. 사용: npm run structure -- data/mock/documents/sample.json
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { mockProvider } from "../../src/ingestion/structuring/mock.ts";
import { adminUrl, target } from "../db/target.ts";
import { pipelineUrl } from "./account.ts";
import { structure } from "./pipeline.ts";

const file = process.argv[2];
if (!file) {
  console.error("사용: npm run structure -- <가상 원문 JSON>");
  process.exit(1);
}
const documents = [JSON.parse(readFileSync(file, "utf8")) as unknown].flat();
const client = new pg.Client({ connectionString: await pipelineUrl(adminUrl(target.dbPort), randomBytes(24).toString("hex")) });
await client.connect();
try {
  for (const document of documents) {
    const outcome = await structure(client, document, mockProvider);
    console.log(JSON.stringify(outcome));
  }
  console.log("Mock 제공자(규칙 추출기) 결과입니다. 검수 도구에서 확인하세요. 자동 승인·게시는 없습니다.");
} finally {
  await client.end();
}
