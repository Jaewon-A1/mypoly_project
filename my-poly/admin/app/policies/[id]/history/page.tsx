// AD-05 정책 하나의 이력과, 초안 저장 전후의 차이.
import { notFound } from "next/navigation";
import { policyDetail } from "../../../../server/repository.ts";
import { HistoryTable } from "../../../history/Table.tsx";
import { differences } from "../parts.tsx";

export const dynamic = "force-dynamic";

export default async function PolicyHistory({ params }: { params: Promise<{ id: string }> }) {
  const detail = await policyDetail((await params).id);
  if (!detail) notFound();
  const changes = detail.draft ? differences(detail.current, detail.draft.content) : [];
  return (
    <>
      <h1>검수·변경 이력</h1>
      <p className="sub">{detail.current.policy.title} · 공개본 개정 번호 {detail.revision} · <a href={`/policies/${detail.id}`}>비교 화면으로</a></p>
      {changes.length > 0 && (
        <section className="card scroll" aria-labelledby="open">
          <h2 id="open">진행 중인 초안의 변경 (전 → 후)</h2>
          <table>
            <thead><tr><th>항목</th><th>공개본</th><th>초안</th></tr></thead>
            <tbody>{changes.map((c) => <tr key={c.label}><td>{c.label}</td><td>{c.before}</td><td>{c.after}</td></tr>)}</tbody>
          </table>
        </section>
      )}
      <HistoryTable entries={detail.history} />
    </>
  );
}
