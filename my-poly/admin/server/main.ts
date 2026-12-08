// 관리자 앱 서버: 관문을 먼저 거치고 통과한 요청만 Next.js가 처리한다. 항상 관리자 전용 루프백 주소에만 연다.
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { resolve } from "node:path";
import next from "next";
import { auditTo, credentialPath, readRecord, verifyPassword } from "./credentials.ts";
import { createGate } from "./gate.ts";
import { ADMIN_HOST, CSRF_HEADER, GATE_HEADER, GATE_SECRET_ENV } from "../guard.ts";

export async function startAdmin(mode: "dev" | "start", port: number): Promise<void> {
  const file = credentialPath();
  try {
    readRecord(file);
  } catch {
    throw new Error("관리자 비밀번호가 설정되지 않았거나 인증 파일이 손상됨. `npm run admin:set-password`를 먼저 실행하세요.");
  }
  // 이 서버를 거치지 않고 Next.js를 직접 띄우면 모든 요청이 거절된다.
  const secret = randomBytes(32).toString("hex");
  process.env[GATE_SECRET_ENV] = secret;
  const app = next({ dev: mode === "dev", dir: resolve(import.meta.dirname, ".."), hostname: ADMIN_HOST, port });
  await app.prepare();
  const handle = app.getRequestHandler();
  const upgrade = app.getUpgradeHandler();
  const gate = createGate({ port, verify: (password) => verifyPassword(file, password), audit: auditTo(file) });

  const server = createServer((request, response) => {
    void (async () => {
      if (await gate.handle(request, response)) return;
      request.headers[GATE_HEADER] = secret;
      // 화면이 쓰기 요청에 실을 토큰. 밖에서 온 같은 이름의 헤더는 덮어쓴다.
      request.headers[CSRF_HEADER] = gate.session(request)!.csrf;
      await handle(request, response);
    })().catch(() => {
      // 오류 내용에는 값이 있을 수 있어 남기지 않는다.
      if (!response.headersSent) response.writeHead(500);
      response.end();
    });
  });
  server.on("upgrade", (request, socket, head) => {
    // 개발 모드의 화면 갱신 연결도 로그인이 필요하다.
    if (mode === "dev" && gate.session(request) && request.headers.origin === `http://${ADMIN_HOST}:${port}`) void upgrade(request, socket, head);
    else socket.destroy();
  });
  await new Promise<void>((done) => server.listen(port, ADMIN_HOST, done));
  process.stdout.write(`관리자 앱: http://${ADMIN_HOST}:${port}\n`);
}
