// V-07 비밀값 노출 검사. 발견한 값은 출력하지 않는다.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { projectFiles, ROOT } from "./files.ts";
import { findSecrets, localSecretValues } from "./rules.ts";

const known = localSecretValues(ROOT);
const files = projectFiles();
const problems = files.flatMap((f) => findSecrets(f.content, known).map((kind) => `${f.path}: ${kind}`));

for (const line of readFileSync(join(ROOT, ".env.example"), "utf8").split(/\r?\n/)) {
  const m = /^\s*([A-Za-z0-9_]+)\s*=\s*\S+/.exec(line);
  if (m) problems.push(`.env.example: ${m[1]}에 값이 있음`);
}

console.log(`비밀값 검사: 파일 ${files.length}개, 문제 ${problems.length}건`);
for (const p of problems) console.log(`  ${p}`);
process.exitCode = problems.length ? 1 : 0;
