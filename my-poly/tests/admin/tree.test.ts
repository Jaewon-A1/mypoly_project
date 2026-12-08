// RAC-13: 조건 삭제와 AND/OR 편집. 편집 결과가 표준 스키마를 통과하고 매칭 엔진의 뜻과 같아야 한다.
import { expect, test } from "vitest";
import { checkTree, editTree } from "../../admin/server/tree.ts";
import { fromRows, toRows } from "../../src/server/repositories/rows.ts";
import { mockPolicy } from "../helpers.ts";

const base = () => {
  const rows = toRows(mockPolicy("M02"));
  const [a, b] = rows.conditions.filter((c) => c.node_type === "condition" && c.role === "required" && c.parent_node_id === null);
  return { rows, a: a!, b: b! };
};
const model = (rows: ReturnType<typeof base>["rows"]) => fromRows(rows)!;

test("RAC-13-2 묶고, 다른 조건을 옮겨 넣고, 종류를 바꾸면 트리가 그대로 읽힌다", () => {
  const { rows, a, b } = base();
  const total = model(rows).eligibility.required.length;
  const wrapped = editTree(rows, { op: "wrap", nodeId: a.node_id, groupType: "any_of" });
  const groupId = wrapped.conditions.find((c) => c.node_type === "any_of")!.node_id;
  const moved = editTree(wrapped, { op: "move", nodeId: b.node_id, parentId: groupId, role: "required" });
  const or = model(moved).eligibility.required.find((n) => "anyOf" in n) as { anyOf: unknown[] };
  expect(or.anyOf).toHaveLength(2);
  expect(model(moved).eligibility.required).toHaveLength(total - 1);
  const and = editTree(moved, { op: "setType", nodeId: groupId, groupType: "all_of" });
  expect(model(and).eligibility.required.some((n) => "allOf" in n)).toBe(true);
  // 풀면 원래 개수로 돌아온다.
  expect(model(editTree(and, { op: "unwrap", nodeId: groupId })).eligibility.required).toHaveLength(total);
});

test("RAC-13-3 중첩 묶음을 만들 수 있고, 자기 안으로는 옮길 수 없다", () => {
  const { rows, a } = base();
  const outer = editTree(rows, { op: "wrap", nodeId: a.node_id, groupType: "any_of" });
  const outerId = outer.conditions.find((c) => c.node_type === "any_of")!.node_id;
  const nested = editTree(outer, { op: "wrap", nodeId: a.node_id, groupType: "all_of" });
  const innerId = nested.conditions.find((c) => c.node_type === "all_of")!.node_id;
  expect(JSON.stringify(model(nested).eligibility.required)).toContain('{"anyOf":[{"allOf":[');
  expect(() => editTree(nested, { op: "move", nodeId: outerId, parentId: innerId, role: "required" })).toThrow("옮길 수 없어요");
  expect(() => editTree(nested, { op: "move", nodeId: outerId, parentId: a.node_id, role: "required" })).toThrow();
});

test("RAC-13-4 묶음의 마지막 항목을 지우거나 빼면 거절한다 (빈 묶음)", () => {
  const { rows, a } = base();
  const wrapped = editTree(rows, { op: "wrap", nodeId: a.node_id, groupType: "any_of" });
  expect(() => editTree(wrapped, { op: "delete", nodeId: a.node_id })).toThrow("빈 묶음");
  expect(() => editTree(wrapped, { op: "move", nodeId: a.node_id, parentId: null, role: "required" })).toThrow("빈 묶음");
  // 묶음째 삭제는 된다.
  const groupId = wrapped.conditions.find((c) => c.node_type === "any_of")!.node_id;
  expect(editTree(wrapped, { op: "delete", nodeId: groupId }).conditions.some((c) => c.node_id === a.node_id)).toBe(false);
});

test("RAC-13-5 삭제하면 근거도 함께 지워지고, 제외 대상으로 옮기면 하위의 구분이 함께 바뀐다", () => {
  const { rows, a, b } = base();
  const deleted = editTree(rows, { op: "delete", nodeId: a.node_id });
  expect(deleted.evidence.some((e) => e.node_id === a.node_id)).toBe(false);
  expect(deleted.conditions).toHaveLength(rows.conditions.length - 1);
  const grouped = editTree(rows, { op: "wrap", nodeId: b.node_id, groupType: "all_of" });
  const groupId = grouped.conditions.find((c) => c.node_type === "all_of")!.node_id;
  const excluded = editTree(grouped, { op: "move", nodeId: groupId, parentId: null, role: "exclusion" });
  expect(excluded.conditions.find((c) => c.node_id === b.node_id)!.role).toBe("exclusion");
  expect(checkTree(excluded.conditions)).toEqual([]);
  expect(model(excluded).eligibility.exclusions.length).toBeGreaterThan(model(rows).eligibility.exclusions.length);
});
