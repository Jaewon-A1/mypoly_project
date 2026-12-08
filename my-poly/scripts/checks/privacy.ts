// V-06 개인정보 처리의 정적 검사. 실행 중 동작(전송·로그)은 검증하지 않는다.
import { projectFiles } from "./files.ts";
import { findPersonalData } from "./rules.ts";

const problems: string[] = [];
const files = projectFiles();
for (const { path, content } of files) {
  for (const kind of findPersonalData(content)) problems.push(`${path}: ${kind}`);
  if (!path.startsWith("src/") && !path.startsWith("admin/")) continue;
  // 입력값은 탭 메모리에만 둔다 (D-58). 주석의 언급도 걸리므로 코드에는 이 이름을 쓰지 않는다.
  const storage = /\b(localStorage|sessionStorage|indexedDB)\b|document\.cookie/.exec(content);
  if (storage) problems.push(`${path}: 브라우저 저장소 사용 (${storage[0]})`);
  if (/NEXT_PUBLIC_[A-Z0-9_]*(KEY|SECRET|TOKEN)/.test(content)) problems.push(`${path}: 브라우저에 노출되는 비밀 변수`);
  if (/^["']use client["']/m.test(content) && /service_role|SUPABASE|mypoly_ingest/.test(content)) {
    problems.push(`${path}: 브라우저 코드의 DB 관리자 키·역할`);
  }
  if (/^["']use client["']/m.test(content) && /process\.env\./.test(content)) {
    problems.push(`${path}: 클라이언트 코드에서 환경변수 접근`);
  }
}

console.log(`개인정보 정적 검사: 파일 ${files.length}개, 문제 ${problems.length}건`);
for (const p of problems) console.log(`  ${p}`);
process.exitCode = problems.length ? 1 : 0;
