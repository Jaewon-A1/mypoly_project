// 규칙으로 쓰는 결과 요약. 매칭 결과의 개수와 확인할 항목 이름만 사용한다.
import type { MatchResult } from "../domain/match.ts";

export function ruleSummary(result: Pick<MatchResult, "groups">): string {
  const { A, B, C, D } = result.groups;
  const checks = [...new Set(B.flatMap((e) => e.conditions.filter((c) => c.state === "needs_check").map((c) => c.label)))];
  const parts = [
    A.length ? `조건이 모두 확인된 정책 ${A.length}건` : "",
    B.length ? `확인해 보면 좋은 정책 ${B.length}건` : "",
    C.length ? `함께 살펴볼 정책 ${C.length}건` : "",
    D.length ? `앞으로 이용할 수 있는 정책 ${D.length}건` : "",
  ].filter(Boolean);
  if (parts.length === 0) return "지금 알려 주신 정보로는 추천할 정책을 찾지 못했어요. 정보를 더 알려 주면 달라질 수 있어요.";
  return `${parts.join(", ")}이 있어요.${checks.length ? ` ${checks.slice(0, 3).join(", ")}을(를) 확인하면 더 정확해져요.` : ""}`;
}
