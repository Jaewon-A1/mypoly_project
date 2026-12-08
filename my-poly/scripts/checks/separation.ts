// 빌드 분리 검사. `npm run build`와 `npm run build:admin` 뒤에 실행한다.
import { spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { request } from "node:http";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { ROOT } from "./files.ts";

const MARKER = "MYPOLY_ADMIN_ONLY";
const PORT = 3303;
const problems: string[] = [];

function contains(folder: string): boolean {
  return readdirSync(join(ROOT, folder), { recursive: true, withFileTypes: true })
    .some((e) => e.isFile() && /\.(js|html|json|rsc)$/.test(e.name) && readFileSync(join(e.parentPath, e.name), "utf8").includes(MARKER));
}
// 표시가 관리자 빌드에는 있어야 검사가 의미를 가진다.
if (!contains("admin/.next/server")) problems.push("관리자 빌드에서 표시를 찾지 못함");
for (const folder of [".next/server", ".next/static"]) if (contains(folder)) problems.push(`공개 빌드(${folder})에 관리자 코드`);
const routes = Object.keys(JSON.parse(readFileSync(join(ROOT, ".next/server/app-paths-manifest.json"), "utf8")));
if (routes.some((r) => /admin|review-tool/i.test(r))) problems.push("공개 빌드에 관리자 경로");

const status = (host: string, method: string, address = "127.0.0.1") => new Promise<number | string>((resolve) => {
  const r = request({ host: address, port: PORT, method, headers: { host }, timeout: 3000 }, (res) => {
    res.resume();
    resolve(res.statusCode!);
  });
  r.on("timeout", () => r.destroy(new Error("timeout")));
  r.on("error", (e: NodeJS.ErrnoException) => resolve(e.code ?? e.message));
  r.end();
});

const server = spawn(process.execPath, [join(ROOT, "scripts/admin.ts"), "start", "-p", String(PORT)], { cwd: ROOT, stdio: "ignore" });
try {
  const local = `127.0.0.1:${PORT}`;
  let ready: number | string = "";
  for (let i = 0; i < 60 && ready !== 200; i++) {
    await new Promise((r) => setTimeout(r, 500));
    ready = await status(local, "GET");
  }
  if (ready !== 200) problems.push(`관리자 골격이 응답하지 않음: ${ready}`);
  for (const [name, got, want] of [
    ["다른 Host", await status("evil.example", "GET"), 403],
    ["쓰기 요청", await status(local, "POST"), 405],
  ] as const) if (got !== want) problems.push(`${name}: ${got} (기대 ${want})`);
  // 외부 인터페이스 주소로는 연결 자체가 안 되어야 한다.
  for (const address of Object.values(networkInterfaces()).flat().filter((a) => a && a.family === "IPv4" && !a.internal).map((a) => a!.address)) {
    const got = await status(local, "GET", address);
    if (typeof got === "number") problems.push(`${address}에서도 열림`);
  }
} finally {
  server.kill();
  // 래퍼를 끝내도 Windows에서는 Next 프로세스가 남을 수 있어 포트가 닫혔는지 확인한다.
  await new Promise((r) => setTimeout(r, 1000));
}
if (typeof (await status(`127.0.0.1:${PORT}`, "GET")) === "number") problems.push("검사 뒤에도 관리자 서버가 남음");

console.log(`빌드 분리 검사: 문제 ${problems.length}건`);
for (const p of problems) console.log(`  ${p}`);
process.exitCode = problems.length ? 1 : 0;
