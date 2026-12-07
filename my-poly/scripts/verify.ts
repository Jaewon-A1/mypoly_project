// quick: 빠른 검사(Stop Hook). full: 단계 완료 전 전체 검사.
// 아직 없는 검증은 "미구현"으로 따로 보여주며 통과로 세지 않는다.
import { spawnSync } from "node:child_process";
import { ROOT } from "./checks/files.ts";

const mode = process.argv[2] === "full" ? "full" : "quick";
const steps: [string, string, boolean][] = [
  ["타입 검사", "typecheck", true],
  ["단위 테스트", "test", true],
  ["통합 테스트 (API·Mock 저장소)", "test:int", true],
  ["SQL 실제 실행 (PGlite: Migration·Seed·제약·RLS·저장소)", "test:db", false],
  ["비밀값 검사", "check:secrets", true],
  ["개인정보 정적 검사", "check:privacy", true],
  ["ESLint", "lint", false],
  ["빌드", "build", false],
  ["E2E (화면 흐름·axe·반응형)", "test:e2e", false],
  ["의존성 취약점", "check:deps", false],
];
const NOT_IMPLEMENTED = [
  "로컬 Supabase·DB 모드 브라우저 검사 (여기서는 실행 안 함. `npm run test:supabase`, `npm run test:e2e:db`로 따로 실행)",
  "운영 검사 (Supabase Cloud)",
  "운영 수집 경로의 저장·AI 전송 직전 권한 차단 (V-37·38: DB 게이트와 검사 함수만 테스트, 수집·AI 호출 경로 없음)",
  "실제 LLM 평가 (추출 정확도·맥락 이해·위기 인식·요약 품질). 가상 응답 평가는 단위 테스트에 포함",
  "접근성 수동 검증 (화면 낭독기·실제 기기, V-15), 화면 기준 이미지 비교 (V-22: 사용자 확인 전)",
];

const results: string[] = [];
let failed = false;
for (const [label, script, quick] of steps) {
  if (mode === "quick" && !quick) {
    results.push(`미실행  ${label}`);
    continue;
  }
  // script 이름은 위 목록의 고정 값뿐이다.
  const r = spawnSync(`npm run --silent ${script}`, { cwd: ROOT, shell: true, encoding: "utf8" });
  const ok = r.status === 0;
  failed ||= !ok;
  results.push(`${ok ? "통과  " : "실패  "}  ${label}`);
  if (!ok) console.log(`\n--- ${label} 출력 ---\n${(r.stdout + r.stderr).split("\n").slice(-30).join("\n")}`);
}

console.log(`\n[verify:${mode}]`);
for (const line of results) console.log(`  ${line}`);
for (const line of NOT_IMPLEMENTED) console.log(`  미구현  ${line}`);
console.log(failed ? "결과: 실패" : "결과: 실행한 검사는 통과");
process.exitCode = failed ? 1 : 0;
