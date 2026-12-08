import type { HistoryEntry } from "../../server/repository.ts";
import { EVENT, when } from "../ui.tsx";

export function HistoryTable({ entries, withPolicy }: { entries: HistoryEntry[]; withPolicy?: boolean }) {
  if (entries.length === 0) return <div className="card"><p>아직 이력이 없어요.</p></div>;
  return (
    <div className="card scroll">
      <table>
        <thead><tr><th>일시</th>{withPolicy && <th>정책</th>}<th>역할</th><th>행동</th><th>내용</th></tr></thead>
        <tbody>{entries.map((h, i) => (
          <tr key={i}>
            <td className="nowrap">{when(h.at)}</td>
            {withPolicy && <td><a href={`/policies/${h.policyId}/history`}>{h.policyId}</a></td>}
            <td>{h.actor ?? "시스템"}</td><td>{EVENT[h.kind] ?? h.kind}</td><td>{h.detail}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
