/** 받는 인자는 모드와 포트뿐이다. 여는 주소는 바꿀 수 없다 (RV-10). */
export function adminArgs([mode, ...rest]: string[]): { mode: "dev" | "start"; port: number } {
  const valid = (mode === "dev" || mode === "start") && (rest.length === 0 || (rest.length === 2 && rest[0] === "-p" && /^\d{1,5}$/.test(rest[1]!)));
  if (!valid) throw new Error("사용: admin dev|start [-p 포트]");
  return { mode: mode as "dev" | "start", port: Number(rest[1] ?? 3300) };
}
