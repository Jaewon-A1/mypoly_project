// 조건·묶음 하나의 구조 조작 (초안에서만). 접어 두어 비교 화면을 어지럽히지 않는다.
import type { ConditionRow, PolicyRows } from "../../../../src/server/repositories/rows.ts";
import { ActionForm } from "../../ActionForm.tsx";
import { GROUP, KIND } from "../../labels.ts";

type Props = { node: ConditionRow; content: PolicyRows; base: { policyId: string; draftId: number; version: number }; version: string };

export function Structure({ node, content, base, version }: Props) {
  const name = node.node_type === "condition" ? `${KIND[node.kind!]} 조건 ${node.node_id}` : `묶음 ${node.node_id}`;
  const action = { type: "structure", ...base, nodeId: node.node_id };
  const inside = (id: string): boolean => id === node.node_id || content.conditions.some((c) => c.node_id === id && c.parent_node_id !== null && inside(c.parent_node_id));
  const targets = content.conditions.filter((c) => c.node_type !== "condition" && !inside(c.node_id));
  return (
    <details>
      <summary>{name} 구조 바꾸기</summary>
      <ActionForm label={`${name} 옮기기`} action={{ ...action, op: "move" }} submit="옮기기" version={version} done="옮겼어요. 영향받는 조건은 다시 승인해야 해요.">
        <label>옮길 곳
          <select name="to">
            <option value="required">신청 자격 (최상위)</option>
            <option value="exclusion">제외 대상 (최상위)</option>
            {targets.map((t) => <option key={t.node_id} value={t.node_id}>{t.role === "required" ? "자격" : "제외"} · 묶음 {t.node_id} · {GROUP[t.node_type]}</option>)}
          </select>
        </label>
      </ActionForm>
      <ActionForm label={`${name} 묶기`} action={{ ...action, op: "wrap" }} submit="새 묶음에 넣기" version={version} done="새 묶음을 만들었어요.">
        <label>새 묶음의 종류<select name="groupType" defaultValue="any_of">{Object.entries(GROUP).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
      </ActionForm>
      {node.node_type !== "condition" && (
        <>
          <ActionForm label={`${name} 종류`} action={{ ...action, op: "setType" }} submit="종류 바꾸기" version={version} done="묶음 종류를 바꿨어요. 안의 조건은 다시 승인해야 해요.">
            <label>묶음의 종류<select name="groupType" defaultValue={node.node_type}>{Object.entries(GROUP).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
          </ActionForm>
          <ActionForm label={`${name} 풀기`} action={{ ...action, op: "unwrap" }} submit="묶음 풀기" version={version} done="묶음을 풀었어요." />
        </>
      )}
      <ActionForm label={`${name} 삭제`} action={{ ...action, op: "delete" }} submit="삭제" tone="danger" version={version} done="초안에서 삭제했어요. 공개본은 그대로예요.">
        <label className="check"><input type="checkbox" name="confirm" required /> {node.node_type === "condition" ? "이 조건과 근거를" : "이 묶음과 안의 조건을"} 지워요. 신청 자격의 범위가 달라질 수 있어요.</label>
      </ActionForm>
    </details>
  );
}
