// 연결 확인용. 최대 10건만 조회하고 필드 구조를 요약한다. 전체 수집용이 아니다.
// 실행 (my-poly에서): node --env-file=.env.local scripts/youthcenter/probe.ts [--out <저장소 밖 폴더>] [--zip 41171,41173] [--bad-key]
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createClient, type PolicyRecord } from "./client.ts";

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
};

// --bad-key: 실제 키 대신 가짜 값으로 오류 응답 형태를 확인한다.
const key = process.argv.includes("--bad-key")
  ? "00000000-0000-0000-0000-000000000000"
  : process.env.YOUTH_POLICY_API_KEY?.trim();

const client = createClient(key);
const result = await client.list({ pageNum: Number(arg("--page") ?? 1), pageSize: 10, zipCd: arg("--zip") });

if (!result.ok) {
  console.log(JSON.stringify(result));
  process.exitCode = 1;
} else {
  console.log("status", result.status, "paging", JSON.stringify(result.paging), "records", result.records.length);
  const out = arg("--out");
  if (out) {
    // 원본은 이용 조건이 확인될 때까지 저장소 안에 두지 않는다.
    if (resolve(out).startsWith(resolve(import.meta.dirname, "../.."))) throw new Error("OUT_INSIDE_REPOSITORY");
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, `sample-${arg("--zip") ? "zip" : "p" + result.paging.pageNum}.json`), JSON.stringify(result.records, null, 1));
  }
  summarize(result.records);
}

function summarize(records: PolicyRecord[]) {
  const keys = [...new Set(records.flatMap((r) => Object.keys(r)))];
  for (const k of keys) {
    const values = records.map((r) => r[k]);
    const types = [...new Set(values.map((v) => (v === null ? "null" : typeof v)))].join("/");
    const filled = values.filter((v) => v !== null && v !== undefined && String(v).trim() !== "");
    const sample = [...new Set(filled.map((v) => String(v).replace(/\s+/g, " ").slice(0, 40)))].slice(0, 3);
    console.log(`${k}\t${types}\t${filled.length}/${records.length}\t${sample.join(" | ")}`);
  }
}
