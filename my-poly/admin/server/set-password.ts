// 관리자 비밀번호 설정. 사용: npm run admin:set-password  (입력은 화면에 보이지 않는다)
import { Writable } from "node:stream";
import { createInterface } from "node:readline/promises";
import { credentialPath, MIN_PASSWORD, setPassword } from "./credentials.ts";

if (!process.stdin.isTTY) throw new Error("터미널에서 직접 실행하세요. 비밀번호를 명령이나 파일로 넘기지 않습니다.");
let muted = false;
const output = new Writable({
  write(chunk, _encoding, done) {
    if (!muted) process.stdout.write(chunk);
    done();
  },
});
const reader = createInterface({ input: process.stdin, output, terminal: true });
async function ask(prompt: string): Promise<string> {
  process.stdout.write(prompt);
  muted = true;
  const answer = await reader.question("");
  muted = false;
  process.stdout.write("\n");
  return answer;
}
try {
  const path = credentialPath();
  const first = await ask(`새 비밀번호 (${MIN_PASSWORD}자 이상): `);
  if (first !== (await ask("한 번 더: "))) throw new Error("두 입력이 다릅니다.");
  await setPassword(path, first);
  process.stdout.write(`저장했습니다: ${path}\n실행 중인 관리자 앱이 있으면 다시 시작해 기존 로그인을 끊으세요.\n`);
} finally {
  reader.close();
}
