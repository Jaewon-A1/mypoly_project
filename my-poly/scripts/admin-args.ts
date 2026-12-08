/** 받는 인자는 모드와 포트뿐이다. 주소를 바꾸는 인자는 거절한다 (RV-10). */
export function adminArgs([mode, ...rest]: string[]): string[] {
  const valid = (mode === "dev" || mode === "start") && (rest.length === 0 || (rest.length === 2 && rest[0] === "-p" && /^\d{1,5}$/.test(rest[1]!)));
  if (!valid) throw new Error("사용: admin dev|start [-p 포트]");
  return [mode, "admin", "-H", "127.0.0.1", "-p", rest[1] ?? "3300"];
}
