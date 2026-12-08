/** 관문(admin/server)이 통과시킨 요청에 붙이는 헤더와 그 값을 담는 환경변수 */
export const GATE_HEADER = "x-mypoly-gate";
export const GATE_SECRET_ENV = "MYPOLY_ADMIN_GATE";
export const CSRF_HEADER = "x-mypoly-csrf";

/**
 * Next.js 안의 2차 방어. 거절할 상태 코드, 통과면 null.
 * 관문이 만든 값이 없으면(직접 실행) 모두 거절하고, Host를 다시 확인한다. 쓰기는 /api/ 의 POST만이다.
 */
export function rejectReason(method: string, host: string | null, gate: string | null, secret: string | undefined, path: string): 403 | 405 | null {
  if (!secret || gate !== secret || !/^127\.0\.0\.1:\d{1,5}$/.test(host ?? "")) return 403;
  return method === "GET" || method === "HEAD" || (method === "POST" && path.startsWith("/api/")) ? null : 405;
}
