"use client";
// 분류 한 구역. 받은 순서 그대로 앞에서 몇 건만 보여주고 "더 보기"로 전부 펼친다. 결과를 버리지 않는다.
import { type ReactNode, useEffect, useRef } from "react";
import { PolicyCard } from "../../components/PolicyCard.tsx";
import type { Evaluation } from "../../domain/ranking.ts";

export const INITIAL_COUNT = { A: 3, B: 3, C: 3, D: 2 } as const;

type Props = {
  id: keyof typeof INITIAL_COUNT;
  title: string;
  items: Evaluation[];
  expanded: boolean;
  onToggle: (expanded: boolean) => void;
  expandedBy: Map<string, string>;
  /** 보여줄 카드가 없을 때의 안내 */
  empty: ReactNode;
};

export function Section({ id, title, items, expanded, onToggle, expandedBy, empty }: Props) {
  const limit = INITIAL_COUNT[id];
  const visible = expanded ? items : items.slice(0, limit);
  const rest = items.length - limit;
  const list = useRef<HTMLUListElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const action = useRef<"opened" | "closed" | null>(null);

  useEffect(() => {
    // 펼치면 새로 나온 첫 카드로, 접으면 버튼이 보이는 위치로 옮긴다.
    if (action.current === "opened") list.current?.children[limit]?.querySelector("a")?.focus();
    if (action.current === "closed") button.current?.scrollIntoView({ block: "nearest" });
    action.current = null;
  }, [expanded, limit]);

  return (
    <section id={`group-${id}`} aria-labelledby={`title-${id}`} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id={`title-${id}`}>{title} <span className="text-text-muted">{items.length}건</span></h2>
        {rest > 0 && <p className="hint">{items.length}건 중 {visible.length}건 보는 중</p>}
      </div>
      {items.length === 0 ? empty : (
        <ul id={`list-${id}`} ref={list} className="cards">
          {visible.map((e) => <li key={e.policyId}><PolicyCard e={e} expandedBy={expandedBy.get(e.policyId)} /></li>)}
        </ul>
      )}
      {rest > 0 && (
        <button ref={button} type="button" className="pill self-center" aria-expanded={expanded} aria-controls={`list-${id}`}
          onClick={() => {
            action.current = expanded ? "closed" : "opened";
            onToggle(!expanded);
          }}>
          {expanded ? "접기" : `더 보기 (${rest}건 남음)`}
          <span className="sr-only"> {title}</span>
        </button>
      )}
    </section>
  );
}
