// quick: 빠른 검사(Stop Hook). full: 단계 완료 전 전체 검사. 단계는 하나씩 순서대로 실행한다.
// 아직 없는 검증은 "미구현"으로 따로 보여주며 통과로 세지 않는다.
// 단계마다 소요 시간·여유 메모리·종료 상태를 남기고, 전체 출력은 verify-logs/에 둔다.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { freemem, totalmem } from "node:os";
import { join } from "node:path";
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
  ["관리자 앱 골격 빌드", "build:admin", false],
  ["공개·관리자 분리와 관리자 로그인 (경로·코드·바인딩·브라우저)", "check:separation", false],
  ["E2E (화면 흐름·axe·반응형)", "test:e2e", false],
  ["의존성 취약점", "check:deps", false],
];
const NOT_IMPLEMENTED = [
  "로컬 Supabase·DB 모드·검수 도구 브라우저 검사 (여기서는 실행 안 함. 시험 전용 DB. `npm run test:supabase`, `npm run test:e2e:db`, `npm run test:e2e:admin`으로 따로 실행)",
  "운영 검사 (Supabase Cloud)",
  "운영 수집 경로의 저장·AI 전송 직전 권한 차단 (V-37·38: DB 게이트와 검사 함수만 테스트, 수집·AI 호출 경로 없음)",
  "실제 LLM 평가 (추출 정확도·맥락 이해·위기 인식·요약 품질). 가상 응답 평가는 단위 테스트에 포함",
  "접근성 수동 검증 (화면 낭독기·실제 기기, V-15), 화면 기준 이미지 비교 (V-22: 사용자 확인 전)",
];
/** 시험 서버가 쓰는 포트. 남아 있으면 다음 시험이 영향을 받는다. */
const TEST_PORTS = [3100, 3101, 3303];
const LOGS = join(ROOT, "verify-logs");
const gb = (bytes: number) => (bytes / 1024 ** 3).toFixed(1);
const listening = (port: number) => new Promise<boolean>((resolve) => {
  const socket = connect(port, "127.0.0.1", () => (socket.end(), resolve(true)));
  socket.on("error", () => resolve(false));
});

/** script 이름은 위 목록의 고정 값뿐이다. */
function run(script: string): Promise<{ ok: boolean; how: string; output: string; seconds: number; lowest: number }> {
  return new Promise((resolve) => {
    const started = Date.now();
    let lowest = freemem();
    const sampler = setInterval(() => (lowest = Math.min(lowest, freemem())), 1000);
    const chunks: Buffer[] = [];
    const child = spawn(`npm run --silent ${script}`, { cwd: ROOT, shell: true });
    child.stdout.on("data", (c: Buffer) => chunks.push(c));
    child.stderr.on("data", (c: Buffer) => chunks.push(c));
    child.on("error", (e) => chunks.push(Buffer.from(`실행 실패: ${e.message}`)));
    child.on("close", (code, signal) => {
      clearInterval(sampler);
      resolve({ ok: code === 0, how: signal ? `신호 ${signal}` : `종료 코드 ${code}`, output: Buffer.concat(chunks).toString(), seconds: Math.round((Date.now() - started) / 1000), lowest });
    });
  });
}

mkdirSync(LOGS, { recursive: true });
const results: string[] = [`        시작 시 여유 메모리 ${gb(freemem())}/${gb(totalmem())}GB`];
let failed = false;
for (const [label, script, quick] of steps) {
  if (mode === "quick" && !quick) {
    results.push(`미실행  ${label}`);
    continue;
  }
  const r = await run(script);
  writeFileSync(join(LOGS, `${script.replaceAll(":", "-")}.log`), r.output);
  failed ||= !r.ok;
  results.push(`${r.ok ? "통과  " : "실패  "}  ${label} — ${r.seconds}초, 최저 여유 ${gb(r.lowest)}GB${r.ok ? "" : `, ${r.how}`}`);
  console.log(results.at(-1));
  if (!r.ok) console.log(`--- ${label} 출력 (전체: verify-logs/) ---\n${r.output.split("\n").slice(-40).join("\n") || "(출력 없음)"}`);
  const left = (await Promise.all(TEST_PORTS.map(async (p) => ((await listening(p)) ? p : 0)))).filter(Boolean);
  if (left.length) {
    failed = true;
    results.push(`실패    ${label} 뒤에 시험 서버가 남음: 포트 ${left.join(", ")}`);
  }
}

console.log(`\n[verify:${mode}]`);
for (const line of results) console.log(`  ${line}`);
console.log(`          끝날 때 여유 메모리 ${gb(freemem())}GB`);
for (const line of NOT_IMPLEMENTED) console.log(`  미구현  ${line}`);
console.log(failed ? "결과: 실패" : "결과: 실행한 검사는 통과");
process.exitCode = failed ? 1 : 0;
