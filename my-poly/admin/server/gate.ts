// 관리자 앱의 관문. 여기를 통과하지 않은 요청은 Next.js에 닿지 않는다 (review-system-spec 6절).
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { ADMIN_HOST } from "../guard.ts";
import type { AuditEvent } from "./credentials.ts";

export const SESSION_COOKIE = "mypoly_admin";
const LOGIN_COOKIE = "mypoly_admin_login";
export const IDLE_MS = 30 * 60_000;
export const ABSOLUTE_MS = 8 * 60 * 60_000;
export const MAX_FAILURES = 5;
export const LOCK_MS = 15 * 60_000;
const BODY_LIMIT = 4096;
export const API_BODY_LIMIT = 64 * 1024;

type Session = { csrf: string; created: number; seen: number };
export type GateOptions = {
  port: number;
  verify: (password: string) => Promise<boolean>;
  audit: (event: AuditEvent) => void;
  now?: () => number;
};

const token = () => randomBytes(32).toString("base64url");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const cookies = (request: IncomingMessage) => Object.fromEntries((request.headers.cookie ?? "").split(";").flatMap((part) => {
  const at = part.indexOf("=");
  return at > 0 ? [[part.slice(0, at).trim(), part.slice(at + 1).trim()]] : [];
}));
// 127.0.0.1은 브라우저가 안전한 출처로 보아 HTTP에서도 Secure 쿠키를 받는다 (check:separation이 아닌 브라우저 시험으로 확인).
const cookie = (name: string, value: string, maxAge?: number) =>
  `${name}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/${maxAge === undefined ? "" : `; Max-Age=${maxAge}`}`;

function send(response: ServerResponse, status: number, body = "", headers: Record<string, string | string[]> = {}) {
  response.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
    ...headers,
  });
  response.end(body);
}

// 화면 디자인은 정하지 않았다 (TK-600). 접근 가능한 최소 형태다.
const page = (nonce: string, message = "") => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>관리자 로그인</title></head><body><main><h1>MyPoly 검수 도구</h1><p>로컬 전용 내부 도구예요.</p>
${message ? `<p role="alert">${message}</p>` : ""}
<form method="post" action="/login"><input type="hidden" name="nonce" value="${nonce}">
<label>비밀번호 <input type="password" name="password" autocomplete="current-password" required autofocus></label>
<button type="submit">로그인</button></form></main></body></html>`;

async function form(request: IncomingMessage): Promise<URLSearchParams | null> {
  if (!request.headers["content-type"]?.startsWith("application/x-www-form-urlencoded")) return null;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > BODY_LIMIT) return null;
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString());
}

export function createGate({ port, verify, audit, now = Date.now }: GateOptions) {
  const sessions = new Map<string, Session>();
  const host = `${ADMIN_HOST}:${port}`;
  let failures = 0;
  let lockedUntil = 0;

  /** 살아 있는 세션이면 사용 시각을 갱신해 돌려준다. */
  function session(request: IncomingMessage): (Session & { id: string }) | null {
    if (request.headers.host !== host) return null;
    const id = cookies(request)[SESSION_COOKIE];
    const found = id ? sessions.get(id) : undefined;
    if (!id || !found) return null;
    if (now() - found.seen > IDLE_MS || now() - found.created > ABSOLUTE_MS) {
      sessions.delete(id);
      return null;
    }
    found.seen = now();
    return { ...found, id };
  }

  const loginPage = (response: ServerResponse, status: number, message?: string) => {
    const nonce = token();
    send(response, status, page(nonce, message), { "Set-Cookie": cookie(LOGIN_COOKIE, nonce, 600) });
  };

  async function login(request: IncomingMessage, response: ServerResponse) {
    const body = await form(request);
    const nonce = cookies(request)[LOGIN_COOKIE];
    if (!body || !nonce || !same(body.get("nonce") ?? "", nonce)) {
      audit("rejected_csrf");
      return loginPage(response, 403, "화면이 오래됐어요. 다시 입력해 주세요.");
    }
    if (now() < lockedUntil) {
      audit("login_locked");
      return loginPage(response, 429, "여러 번 틀려 잠시 막았어요. 15분 뒤에 다시 시도해 주세요.");
    }
    // 확인하기 전에 세어, 동시에 보내도 제한을 넘지 못하게 한다.
    if (++failures >= MAX_FAILURES) {
      lockedUntil = now() + LOCK_MS;
      failures = 0;
    }
    if (!(await verify(body.get("password") ?? ""))) {
      audit("login_failed");
      return loginPage(response, 401, "비밀번호가 맞지 않아요.");
    }
    failures = 0;
    lockedUntil = 0;
    const id = token();
    sessions.set(id, { csrf: token(), created: now(), seen: now() });
    audit("login");
    send(response, 303, "", { Location: "/", "Set-Cookie": [cookie(SESSION_COOKIE, id), cookie(LOGIN_COOKIE, "", 0)] });
  }

  const sameOrigin = (request: IncomingMessage) => {
    const site = request.headers["sec-fetch-site"];
    return request.headers.origin === `http://${host}` && (site === undefined || site === "same-origin");
  };

  /** 응답을 끝냈으면 true, 로그인한 요청이라 Next.js로 넘길 것이면 false. */
  async function handle(request: IncomingMessage, response: ServerResponse): Promise<boolean> {
    // DNS 재바인딩: 다른 이름으로 들어온 요청은 로그인 화면도 주지 않는다.
    if (request.headers.host !== host) return send(response, 403), true;
    const path = new URL(request.url ?? "/", `http://${host}`).pathname;
    const read = request.method === "GET" || request.method === "HEAD";
    const current = session(request);

    if (!read) {
      const api = path.startsWith("/api/");
      if (request.method !== "POST" || (!api && path !== "/login" && path !== "/logout")) return send(response, current ? 405 : 401), true;
      if (!sameOrigin(request)) {
        audit("rejected_origin");
        return send(response, 403), true;
      }
      if (api) {
        if (!current) return send(response, 401), true;
        const token = request.headers["x-csrf-token"];
        if (typeof token !== "string" || !same(token, current.csrf)) {
          audit("rejected_csrf");
          return send(response, 403), true;
        }
        // 크기를 미리 알 수 없는 본문은 받지 않는다.
        const length = Number(request.headers["content-length"]);
        if (!request.headers["content-type"]?.startsWith("application/json") || !(length >= 0 && length <= API_BODY_LIMIT)) return send(response, 413), true;
        return false;
      }
      if (path === "/login") return await login(request, response), true;
      if (!current) return send(response, 401), true;
      if (!same((await form(request))?.get("csrf") ?? "", current.csrf)) {
        audit("rejected_csrf");
        return send(response, 403), true;
      }
      sessions.delete(current.id);
      audit("logout");
      return send(response, 303, "", { Location: "/login", "Set-Cookie": cookie(SESSION_COOKIE, "", 0) }), true;
    }

    if (path === "/login") return loginPage(response, 200), true;
    if (!current) {
      if (path === "/") return send(response, 303, "", { Location: "/login" }), true;
      return send(response, 401), true;
    }
    if (path === "/logout") {
      // GET은 아무것도 바꾸지 않는다. 확인 화면만 보여준다.
      return send(response, 200, `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>로그아웃</title></head><body><main>
<form method="post" action="/logout"><input type="hidden" name="csrf" value="${current.csrf}"><button type="submit">로그아웃</button></form></main></body></html>`), true;
    }
    return false;
  }

  return { handle, session };
}
