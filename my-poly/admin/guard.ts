/** 거절할 상태 코드, 통과면 null. Host 확인은 DNS 재바인딩을 막는다 (RV-11). 골격에는 쓰기 요청이 없다. */
export function rejectReason(method: string, host: string | null): 403 | 405 | null {
  if (!/^127\.0\.0\.1:\d{1,5}$/.test(host ?? "")) return 403;
  return method === "GET" || method === "HEAD" ? null : 405;
}
