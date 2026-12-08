// 저장 행 형태의 조건 트리 규칙. 검수 도구의 편집과 구조화 결과 검증이 함께 쓴다.
import type { ConditionRow } from "../server/repositories/rows.ts";

/** 부모가 있고, 순환이 없고, 묶음마다 하위 항목이 있고, 하위는 상위와 같은 구분이어야 한다. */
export function checkTree(rows: ConditionRow[]): string[] {
  const byId = new Map(rows.map((r) => [r.node_id, r]));
  const problems: string[] = [];
  if (byId.size !== rows.length) problems.push("같은 노드 ID가 있어요.");
  for (const row of rows) {
    const seen = new Set([row.node_id]);
    for (let at = row.parent_node_id; at !== null; at = byId.get(at)!.parent_node_id) {
      const parent = byId.get(at);
      if (!parent || parent.node_type === "condition") return ["상위 묶음이 없거나 묶음이 아니에요."];
      if (seen.has(at)) return ["묶음이 서로를 품고 있어요."];
      if (parent.role !== row.role) return ["신청 자격과 제외 대상을 한 묶음에 섞을 수 없어요."];
      seen.add(at);
    }
    if (row.node_type !== "condition" && !rows.some((r) => r.parent_node_id === row.node_id)) problems.push("빈 묶음이 생겨요. 묶음을 삭제하거나 풀어 주세요.");
  }
  return problems;
}

