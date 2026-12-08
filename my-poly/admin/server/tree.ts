// 초안의 조건 트리 편집. 묶음의 뜻은 매칭 엔진과 같다: all_of(모두), any_of(하나 이상), 최상위는 모두 충족.
// 빈 묶음은 만들지 않는다. 빈 any_of는 아무도 통과할 수 없고 빈 all_of는 누구나 통과하게 된다.
import type { ConditionRow, PolicyRows } from "../../src/server/repositories/rows.ts";

export type TreeOp =
  | { op: "delete"; nodeId: string }
  | { op: "wrap"; nodeId: string; groupType: "all_of" | "any_of" }
  | { op: "unwrap"; nodeId: string }
  | { op: "setType"; nodeId: string; groupType: "all_of" | "any_of" }
  /** parentId가 없으면 role의 최상위로 */
  | { op: "move"; nodeId: string; parentId: string | null; role: "required" | "exclusion" };

export class TreeError extends Error {}

const children = (rows: ConditionRow[], id: string) => rows.filter((r) => r.parent_node_id === id);
const subtree = (rows: ConditionRow[], id: string): string[] => [id, ...children(rows, id).flatMap((c) => subtree(rows, c.node_id))];
const siblings = (rows: ConditionRow[], parent: string | null, role: ConditionRow["role"]) =>
  rows.filter((r) => r.parent_node_id === parent && r.role === role);
const nextPosition = (rows: ConditionRow[], parent: string | null, role: ConditionRow["role"]) =>
  siblings(rows, parent, role).reduce((n, r) => Math.max(n, r.position + 1), 0);

/** 쓰지 않은 노드 ID */
export function newNodeId(rows: { node_id: string }[]): string {
  const used = new Set(rows.map((r) => r.node_id));
  let n = 1;
  while (used.has(`g${n}`)) n++;
  return `g${n}`;
}

function group(base: ConditionRow, nodeId: string, type: "all_of" | "any_of"): ConditionRow {
  return {
    ...base, node_id: nodeId, node_type: type, condition_id: null, kind: null, constraint_state: null, value: null, original_text: null,
    structured_by: null, verification_level: null, meaning_confirmed: false, assumed: false, anomaly: "none",
  };
}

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
    if (row.node_type !== "condition" && !children(rows, row.node_id).length) problems.push("빈 묶음이 생겨요. 묶음을 삭제하거나 풀어 주세요.");
  }
  return problems;
}

export function editTree(content: PolicyRows, change: TreeOp): PolicyRows {
  const next = structuredClone(content);
  const rows = next.conditions;
  const node = rows.find((r) => r.node_id === change.nodeId);
  if (!node) throw new TreeError("조건이나 묶음을 찾을 수 없어요.");

  if (change.op === "delete") {
    const gone = new Set(subtree(rows, node.node_id));
    next.conditions = rows.filter((r) => !gone.has(r.node_id));
    next.evidence = next.evidence.filter((e) => !gone.has(e.node_id));
  } else if (change.op === "wrap") {
    const id = newNodeId(rows);
    rows.push(group(node, id, change.groupType));
    node.parent_node_id = id;
    node.position = 0;
  } else if (change.op === "unwrap") {
    if (node.node_type === "condition") throw new TreeError("묶음만 풀 수 있어요.");
    let position = nextPosition(rows, node.parent_node_id, node.role);
    for (const child of children(rows, node.node_id).sort((a, b) => a.position - b.position)) {
      child.parent_node_id = node.parent_node_id;
      child.position = position++;
    }
    next.conditions = rows.filter((r) => r !== node);
  } else if (change.op === "setType") {
    if (node.node_type === "condition") throw new TreeError("묶음의 종류만 바꿀 수 있어요.");
    node.node_type = change.groupType;
  } else {
    const inside = new Set(subtree(rows, node.node_id));
    const parent = change.parentId === null ? null : rows.find((r) => r.node_id === change.parentId);
    if (parent === undefined || (parent && (parent.node_type === "condition" || inside.has(parent.node_id)))) {
      throw new TreeError("그곳으로는 옮길 수 없어요.");
    }
    const role = parent ? parent.role : change.role;
    node.position = nextPosition(rows.filter((r) => r !== node), parent?.node_id ?? null, role);
    node.parent_node_id = parent?.node_id ?? null;
    for (const row of rows) if (inside.has(row.node_id)) row.role = role;
  }
  const problems = checkTree(next.conditions);
  if (problems.length) throw new TreeError(problems[0]!);
  return next;
}
