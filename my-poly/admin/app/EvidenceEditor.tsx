"use client";
// 근거 여러 개의 추가·수정·삭제. 원문에 그대로 있는지 바로 보여준다 (승인 때 서버가 다시 확인한다).
import { useState } from "react";
import { quotedIn } from "../../src/domain/text.ts";

export type EvidenceItem = { sourceField: string; quote: string };

export function EvidenceEditor({ name, initial, original }: { name: string; initial: EvidenceItem[]; original: Record<string, string> | null }) {
  const [items, setItems] = useState(initial.map((e, key) => ({ ...e, key })));
  const [nextKey, setNextKey] = useState(initial.length);
  const change = (key: number, patch: Partial<EvidenceItem>) => setItems(items.map((e) => (e.key === key ? { ...e, ...patch } : e)));
  const status = (e: EvidenceItem) => {
    if (!e.quote.trim()) return ["off", "빈 근거는 저장하지 않아요"];
    if (!original) return ["warn", "! 원문을 확인할 수 없음"];
    if (quotedIn(original[e.sourceField], e.quote)) return ["ok", "✓ 그 원문 항목에 있음"];
    return Object.values(original).some((v) => quotedIn(v, e.quote)) ? ["warn", "! 다른 원문 항목에 있음"] : ["err", "✕ 원문에 없음"];
  };
  return (
    <fieldset>
      <legend className="sub" style={{ margin: 0 }}>원문 근거 ({items.length}개)</legend>
      <input type="hidden" name={name} value={JSON.stringify(items.map(({ sourceField, quote }) => ({ sourceField, quote })))} />
      {items.map((e, i) => {
        const [tone, text] = status(e);
        return (
          <div key={e.key} className="cond">
            <label>근거 {i + 1}의 원문 항목
              <input list={`${name}-fields`} value={e.sourceField} onChange={(event) => change(e.key, { sourceField: event.target.value })} />
            </label>
            <label>근거 {i + 1}의 문장 (원문 그대로)
              <textarea rows={2} value={e.quote} onChange={(event) => change(e.key, { quote: event.target.value })} />
            </label>
            <div className="row">
              <span className={`b ${tone}`}>{text}</span>
              <button type="button" onClick={() => setItems(items.filter((x) => x.key !== e.key))}>근거 {i + 1} 삭제</button>
            </div>
          </div>
        );
      })}
      <datalist id={`${name}-fields`}>{Object.keys(original ?? {}).map((k) => <option key={k} value={k} />)}</datalist>
      <button type="button" onClick={() => { setItems([...items, { sourceField: "", quote: "", key: nextKey }]); setNextKey(nextKey + 1); }}>근거 추가</button>
    </fieldset>
  );
}
