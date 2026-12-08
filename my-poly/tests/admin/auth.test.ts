// RAC-01, RAC-10: 관리자 인증 관문. 실제 HTTP 서버에 관문만 올려 확인한다 (Next.js 자리는 "통과" 응답).
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { auditTo, credentialPath, setPassword, verifyPassword } from "../../admin/server/credentials.ts";
import { ABSOLUTE_MS, createGate, IDLE_MS, LOCK_MS, MAX_FAILURES, SESSION_COOKIE } from "../../admin/server/gate.ts";

const PASSWORD = "[가상] 시험 전용 비밀번호";
const dir = mkdtempSync(join(tmpdir(), "mypoly-admin-"));
const file = join(dir, "auth.json");
let server: Server;
let port: number;
let origin: string;
let clock: number;

beforeAll(async () => {
  await setPassword(file, PASSWORD);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));
beforeEach(async () => {
  clock = 1_000_000;
  server = createServer();
  await new Promise<void>((done) => server.listen(0, "127.0.0.2", done));
  port = (server.address() as AddressInfo).port;
  origin = `http://127.0.0.2:${port}`;
  const gate = createGate({ port, verify: (p) => verifyPassword(file, p), audit: auditTo(file), now: () => clock });
  server.on("request", (req, res) => void gate.handle(req, res).then((handled) => handled || res.end("PASSED")));
});
afterEach(() => new Promise((done) => server.close(done)));

type Reply = { status: number; headers: Record<string, string | string[] | undefined>; body: string };
function send(path: string, options: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Reply> {
  return new Promise((done, fail) => {
    const r = request({ host: "127.0.0.2", port, path, method: options.method ?? "GET", headers: options.headers }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => done({ status: res.statusCode!, headers: res.headers, body }));
    });
    r.on("error", fail);
    r.end(options.body);
  });
}
const setCookies = (reply: Reply) => ([] as string[]).concat(reply.headers["set-cookie"] ?? []);
const value = (reply: Reply, name: string) => setCookies(reply).map((c) => c.split(";")[0]!).find((c) => c.startsWith(`${name}=`)) ?? "";
const post = (path: string, fields: Record<string, string>, cookie: string, headers: Record<string, string> = {}) =>
  send(path, { method: "POST", body: new URLSearchParams(fields).toString(), headers: { origin, cookie, "content-type": "application/x-www-form-urlencoded", ...headers } });

async function loginForm() {
  const page = await send("/login");
  return { cookie: value(page, "mypoly_admin_login"), nonce: /name="nonce" value="([^"]+)"/.exec(page.body)![1]! };
}
async function login(password = PASSWORD, headers: Record<string, string> = {}) {
  const f = await loginForm();
  return post("/login", { nonce: f.nonce, password }, f.cookie, headers);
}
const signedIn = async () => value(await login(), SESSION_COOKIE);
const home = (cookie: string) => send("/", { headers: { cookie } });

describe("RAC-01-1 로그인하지 않으면 아무것도 통과하지 않는다", () => {
  test("화면은 로그인으로, 그 밖의 경로와 쓰기는 401", async () => {
    expect((await send("/")).status).toBe(303);
    for (const path of ["/policies", "/api/x", "/_next/static/chunks/a.js", "/logout"]) expect((await send(path)).status, path).toBe(401);
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) expect((await send("/api/x", { method, headers: { origin } })).status, method).toBe(401);
    expect((await home(`${SESSION_COOKIE}=forged`)).status).toBe(303);
  });
});

describe("로그인과 세션", () => {
  test("RAC-10-1 맞는 비밀번호만 통과하고 쿠키는 HttpOnly·Secure·SameSite=Strict", async () => {
    expect((await login("[가상] 틀린 비밀번호입니다")).status).toBe(401);
    const ok = await login();
    expect(ok.status).toBe(303);
    const cookie = setCookies(ok).find((c) => c.startsWith(`${SESSION_COOKIE}=`))!;
    for (const attribute of ["HttpOnly", "Secure", "SameSite=Strict", "Path=/"]) expect(cookie).toContain(attribute);
    expect((await home(value(ok, SESSION_COOKIE))).body).toBe("PASSED");
    // 로그인해도 /api/ 밖의 쓰기 경로는 없고, /api/ 는 CSRF 토큰이 있어야 한다.
    expect((await post("/policies", {}, value(ok, SESSION_COOKIE))).status).toBe(405);
    expect((await post("/api/x", {}, value(ok, SESSION_COOKIE))).status).toBe(403);
  });

  test("RAC-10-2 유휴 30분, 전체 8시간이면 만료한다", async () => {
    let cookie = await signedIn();
    clock += IDLE_MS - 1;
    expect((await home(cookie)).status).toBe(200);
    clock += IDLE_MS + 1;
    expect((await home(cookie)).status).toBe(303);
    cookie = await signedIn();
    for (let passed = 0; passed <= ABSOLUTE_MS; passed += IDLE_MS - 1) {
      clock += IDLE_MS - 1;
      await home(cookie);
    }
    expect((await home(cookie)).status).toBe(303);
  });

  test("RAC-10-3 로그아웃은 토큰이 맞는 POST만, GET은 바꾸지 않는다", async () => {
    const cookie = await signedIn();
    const confirm = await send("/logout", { headers: { cookie } });
    const csrf = /name="csrf" value="([^"]+)"/.exec(confirm.body)![1]!;
    expect((await home(cookie)).status).toBe(200);
    expect((await post("/logout", { csrf: "wrong" }, cookie)).status).toBe(403);
    expect((await post("/logout", { csrf }, cookie)).status).toBe(303);
    expect((await home(cookie)).status).toBe(303);
  });
});

describe("위조 요청과 반복 시도", () => {
  test("RAC-01-2 다른 Host·Origin·사이트의 요청은 거절한다", async () => {
    const cookie = await signedIn();
    for (const host of [`localhost:${port}`, `evil.example:${port}`, "127.0.0.2", `127.0.0.1:${port}`]) {
      expect((await send("/", { headers: { host, cookie } })).status, host).toBe(403);
    }
    for (const headers of [{ origin: "http://evil.example" }, { origin: "null" }, { origin: `http://127.0.0.2:${port + 1}` }, { "sec-fetch-site": "cross-site" }] as Record<string, string>[]) {
      expect((await login(PASSWORD, headers)).status, JSON.stringify(headers)).toBe(403);
    }
    expect((await send("/login", { method: "POST", headers: { cookie } })).status).toBe(403);
  });

  test("RAC-10-4 로그인 화면의 값 없이 보낸 로그인과 큰 본문은 거절한다", async () => {
    const f = await loginForm();
    expect((await post("/login", { nonce: "wrong", password: PASSWORD }, f.cookie)).status).toBe(403);
    expect((await post("/login", { nonce: f.nonce, password: PASSWORD }, "")).status).toBe(403);
    expect((await post("/login", { nonce: f.nonce, password: "a".repeat(10_000) }, f.cookie)).status).toBe(403);
  });

  test("RAC-10-5 5번 틀리면 맞는 비밀번호도 15분 동안 막는다 (동시에 보내도 같다)", async () => {
    const results = await Promise.all(Array.from({ length: MAX_FAILURES + 3 }, () => login("[가상] 틀린 비밀번호입니다")));
    expect(results.filter((r) => r.status === 401)).toHaveLength(MAX_FAILURES);
    expect(results.filter((r) => r.status === 429)).toHaveLength(3);
    expect((await login()).status).toBe(429);
    clock += LOCK_MS + 1;
    expect((await login()).status).toBe(303);
  });
});

describe("RAC-01 쓰기 API의 관문", () => {
  const call = async (cookie: string, token: string, headers: Record<string, string> = {}, body = "{}") =>
    send("/api/action", { method: "POST", body, headers: { origin, cookie, "content-type": "application/json", "content-length": String(Buffer.byteLength(body)), "x-csrf-token": token, ...headers } });

  test("RAC-01-1 RAC-01-2 세션·Origin·CSRF·형식·크기를 모두 통과해야 넘어간다", async () => {
    const cookie = await signedIn();
    const token = /name="csrf" value="([^"]+)"/.exec((await send("/logout", { headers: { cookie } })).body)![1]!;
    expect((await call(cookie, token)).body).toBe("PASSED");
    expect((await call("", token)).status).toBe(401);
    expect((await call(cookie, "wrong")).status).toBe(403);
    expect((await call(cookie, token, { origin: "http://evil.example" })).status).toBe(403);
    expect((await call(cookie, token, { "content-type": "text/plain" })).status).toBe(413);
    expect((await call(cookie, token, {}, JSON.stringify({ a: "x".repeat(70_000) }))).status).toBe(413);
    // 세션이 만료된 뒤의 저장은 401이다.
    clock += IDLE_MS + 1;
    expect((await call(cookie, token)).status).toBe(401);
  });
});

describe("비밀값 보관", () => {
  test("RAC-10-6 검증값만 저장하고, 짧은 비밀번호와 저장소 안 경로는 거절한다", async () => {
    const stored = readFileSync(file, "utf8");
    expect(stored).not.toContain(PASSWORD);
    await expect(setPassword(file, "짧은비밀번호")).rejects.toThrow("12자");
    expect(() => credentialPath({ MYPOLY_ADMIN_AUTH_FILE: join(import.meta.dirname, "auth.json") })).toThrow("저장소 밖");
    expect(() => credentialPath({ MYPOLY_ADMIN_AUTH_FILE: "auth.json" })).toThrow();
    writeFileSync(join(dir, "broken.json"), "{}");
    await expect(verifyPassword(join(dir, "broken.json"), PASSWORD)).rejects.toThrow();
  });

  test("감사 기록에는 시각과 사건 이름만 남는다", async () => {
    await login("[가상] 틀린 비밀번호입니다");
    await signedIn();
    const lines = readFileSync(join(dir, "audit.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, string>);
    expect(lines.every((l) => Object.keys(l).join() === "at,event")).toBe(true);
    expect(lines.map((l) => l.event)).toContain("login_failed");
    expect(readFileSync(join(dir, "audit.log"), "utf8")).not.toContain("비밀번호");
  });
});
