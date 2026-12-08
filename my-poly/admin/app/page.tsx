// AD-01 대시보드. 숫자는 지금 DB의 집계이며, 누르면 같은 기준의 목록을 연다.
import { overview } from "../server/repository.ts";
import { DraftBadge, EVENT, PublishBadge, RecruitBadge, when } from "./ui.tsx";

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  const { counts, priority, recent } = await overview();
  const cards: [string, number, string][] = [
    ["전체 정책", counts.total, "/policies?recruit=all"],
    ["검수 대기 초안", counts.submitted, "/policies?recruit=all&draft=submitted"],
    ["작성 중 초안", counts.editing, "/policies?recruit=all&draft=draft"],
    ["게시 승인 대기", counts.awaitingApproval, "/policies?recruit=all&draft=reviewed"],
    ["전체 검수 완료 공개본", counts.reviewDone, "/policies?recruit=all&review=done"],
    ["공개 중", counts.visible, "/policies?recruit=all&publish=visible"],
    ["공개 보류", counts.held, "/policies?recruit=all&publish=held"],
    ["공개 중단", counts.withdrawn, "/policies?recruit=all&publish=withdrawn"],
    ["권한 확인이 필요한 출처", counts.sourcesToCheck, "/sources"],
  ];
  return (
    <>
      <h1>대시보드</h1>
      <p className="sub">지금 DB 기준이에요. 한 정책이 여러 항목에 함께 셀 수 있어요(예: 공개 중이면서 초안 작성 중).</p>
      <div className="grid">
        {cards.map(([label, n, href]) => (
          <a key={label} className="card" href={href}>{label}<span className="num">{n}</span></a>
        ))}
      </div>
      <div className="two">
        <section className="card scroll" aria-labelledby="priority">
          <h2 id="priority">우선 검수 대상</h2>
          {priority.length === 0 ? <p>지금 검수할 정책이 없어요.</p> : (
            <table>
              <thead><tr><th>순위</th><th>정책</th><th>모집</th><th>초안</th><th>공개</th></tr></thead>
              <tbody>{priority.map((p) => (
                <tr key={p.id}><td>{p.tier}</td><td><a href={`/policies/${p.id}`}>{p.title}</a></td><td><RecruitBadge status={p.recruit} /></td><td><DraftBadge state={p.draftState} /></td><td><PublishBadge state={p.publishState} visible={p.visible} /></td></tr>
              ))}</tbody>
            </table>
          )}
          <p className="sub">순위: ① 모집 중 전국 ② 경기 ③ 광명·안양 ④ 신청 예정 ⑤ 기타</p>
        </section>
        <section className="card scroll" aria-labelledby="recent">
          <h2 id="recent">최근 검수·변경</h2>
          {recent.length === 0 ? <p>아직 이력이 없어요.</p> : (
            <table>
              <thead><tr><th>일시</th><th>정책</th><th>행동</th></tr></thead>
              <tbody>{recent.map((h, i) => (
                <tr key={i}><td className="nowrap">{when(h.at)}</td><td><a href={`/policies/${h.policyId}/history`}>{h.policyId}</a></td><td>{EVENT[h.kind] ?? h.kind}</td></tr>
              ))}</tbody>
            </table>
          )}
        </section>
      </div>
    </>
  );
}
