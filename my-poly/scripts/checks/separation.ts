// 빌드 분리와 관리자 앱 실행 검사. `npm run build`와 `npm run build:admin` 뒤에 실행한다.
// 실제 서버를 띄워 브라우저로 로그인하며, 비밀번호는 실행마다 임시 폴더에 새로 만든다.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { request } from "node:http";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { setPassword } from "../../admin/server/credentials.ts";
import { ROOT } from "./files.ts";

const MARKER = "MYPOLY_ADMIN_ONLY";
const PORT = 3303;
const origin = `http://127.0.0.2:${PORT}`;
const problems: string[] = [];
const expect = (name: string, got: unknown, want: unknown) => {
  if (got !== want) problems.push(`${name}: ${String(got)} (기대 ${String(want)})`);
};

function contains(folder: string, text: string): boolean {
  return readdirSync(join(ROOT, folder), { recursive: true, withFileTypes: true })
    .some((e) => e.isFile() && /\.(js|html|json|rsc)$/.test(e.name) && readFileSync(join(e.parentPath, e.name), "utf8").includes(text));
}
// 표시가 관리자 빌드에는 있어야 검사가 의미를 가진다.
expect("관리자 빌드의 표시", contains("admin/.next/server", MARKER), true);
for (const folder of [".next/server", ".next/static"]) {
  for (const text of [MARKER, "MYPOLY_ADMIN_AUTH_FILE", "mypoly_admin_login"]) expect(`공개 빌드(${folder})의 ${text}`, contains(folder, text), false);
}
const routes = Object.keys(JSON.parse(readFileSync(join(ROOT, ".next/server/app-paths-manifest.json"), "utf8")));
expect("공개 빌드의 관리자 경로", routes.some((r) => /admin|login|review-tool/i.test(r)), false);

const status = (host: string, method = "GET", address = "127.0.0.2", path = "/") => new Promise<number | string>((resolve) => {
  const r = request({ host: address, port: PORT, method, path, headers: { host, "x-middleware-subrequest": "proxy" }, timeout: 3000 }, (res) => {
    res.resume();
    resolve(res.statusCode!);
  });
  r.on("timeout", () => r.destroy(new Error("timeout")));
  r.on("error", (e: NodeJS.ErrnoException) => resolve(e.code ?? e.message));
  r.end();
});

async function withServer(args: string[], env: NodeJS.ProcessEnv, ready: number, work: () => Promise<void>) {
  // 서버를 직접 띄워(셸·중간 프로세스 없이) 끝낼 때 함께 끝나게 한다.
  const server = spawn(process.execPath, args, { cwd: ROOT, stdio: "ignore", env });
  try {
    let got: number | string = "";
    for (let i = 0; i < 60 && got !== ready; i++) {
      await new Promise((r) => setTimeout(r, 500));
      got = await status(`127.0.0.2:${PORT}`);
    }
    expect(`서버 준비(${args.at(0)})`, got, ready);
    await work();
  } finally {
    server.kill();
    for (let i = 0; i < 20 && typeof (await status(`127.0.0.2:${PORT}`)) === "number"; i++) await new Promise((r) => setTimeout(r, 250));
    expect("검사 뒤 남은 서버", typeof (await status(`127.0.0.2:${PORT}`)), "string");
  }
}

const dir = mkdtempSync(join(tmpdir(), "mypoly-admin-check-"));
const password = randomBytes(18).toString("base64url");
const authFile = join(dir, "auth.json");
try {
  await setPassword(authFile, password);
  // 개발용 DB를 건드리지 않도록 닿지 않는 주소를 준다. 로그인과 분리만 확인한다.
  const env = { ...process.env, MYPOLY_ADMIN_AUTH_FILE: authFile, REVIEW_DATABASE_URL: "postgresql://nobody@127.0.0.1:1/none" };

  await withServer([join(ROOT, "scripts/admin.ts"), "start", "-p", String(PORT)], env, 303, async () => {
    expect("다른 Host", await status("evil.example"), 403);
    expect("로그인 없는 쓰기", await status(`127.0.0.2:${PORT}`, "POST"), 401);
    expect("공개 서비스 주소(127.0.0.1)에서는 닫힘", typeof (await status(`127.0.0.2:${PORT}`, "GET", "127.0.0.1")), "string");
    expect("로그인 없는 다른 경로", await status(`127.0.0.2:${PORT}`, "GET", "127.0.0.2", "/_next/data/x.json"), 401);
    for (const address of Object.values(networkInterfaces()).flat().filter((a) => a && a.family === "IPv4" && !a.internal).map((a) => a!.address)) {
      expect(`${address}에서의 접속`, typeof (await status(`127.0.0.2:${PORT}`, "GET", address)), "string");
    }
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.goto(origin);
      expect("로그인 화면 주소", new URL(page.url()).pathname, "/login");
      await page.getByLabel("비밀번호").fill(password);
      await page.getByRole("button", { name: "로그인" }).click();
      await page.waitForURL(`${origin}/`);
      expect("로그인 뒤 화면", await page.getByText("MyPoly 검수 도구", { exact: true }).count(), 1);
      await page.getByRole("link", { name: "로그아웃" }).click();
      await page.getByRole("button", { name: "로그아웃" }).click();
      await page.waitForURL(`${origin}/login`);
      await page.goto(origin);
      expect("로그아웃 뒤 주소", new URL(page.url()).pathname, "/login");
    } finally {
      await browser.close();
    }
  });

  // 관문 없이 Next.js를 직접 띄우면 모두 거절한다.
  const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
  await withServer([next, "start", "admin", "-H", "127.0.0.2", "-p", String(PORT)], env, 403, async () => {
    expect("직접 실행의 쓰기", await status(`127.0.0.2:${PORT}`, "POST"), 403);
  });
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(`빌드 분리·관리자 인증 검사: 문제 ${problems.length}건`);
for (const p of problems) console.log(`  ${p}`);
process.exitCode = problems.length ? 1 : 0;
