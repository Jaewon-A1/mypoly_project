/** 관문(admin/server)이 통과시킨 요청에 붙이는 헤더와 그 값을 담는 환경변수 */
export const GATE_HEADER = "x-mypoly-gate";
export const GATE_SECRET_ENV = "MYPOLY_ADMIN_GATE";

/**
 * Next.js 안의 2차 방어. 거절할 상태 코드, 통과면 null.
 * 관문이 만든 값이 없으면(직접 실행) 모두 거절하고, Host를 다시 확인하며, 화면은 읽기만 허용한다.
 */
export function rejectReason(method: string, host: string | null, gate: string | null, secret: string | undefined): 403 | 405 | null {
  if (!secret || gate !== secret || !/^127\.0\.0\.1:\d{1,5}$/.test(host ?? "")) return 403;
  return method === "GET" || method === "HEAD" ? null : 405;
}
