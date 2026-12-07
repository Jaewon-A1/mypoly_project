// CP-04 정책 카드. 판정 결과에 있는 값만 보여주며 맞춤도 점수는 표시하지 않는다.
import Link from "next/link";
import type { Category } from "../domain/model/common.ts";
import type { Evaluation } from "../domain/ranking.ts";
import type { Recruit } from "../domain/recruit.ts";
import { CategoryTile } from "./Icon.tsx";
import { periodShort, RecruitBadge, VerdictBadge } from "./ui.tsx";

type Base = { id: string; title: string; category: Category; benefitText: string | null; recruit: Recruit };

function Shell({ base, badges, children }: { base: Base; badges: React.ReactNode; children?: React.ReactNode }) {
  return (
    <article className="card" data-policy={base.id}>
      <div className="flex flex-wrap gap-2">{badges}</div>
      <div className="flex items-center gap-3">
        <CategoryTile category={base.category} />
        <h3><Link href={`/policies/${base.id}`} className="!text-text">{base.title}</Link></h3>
      </div>
      <p>
        <strong>{base.benefitText ?? "지원 내용이 확인되지 않았어요"}</strong>
        <span className="hint"> · {periodShort(base.recruit)}</span>
      </p>
      {children}
    </article>
  );
}

/** 확인된 조건과 확인할 조건 (UC-06-9). 조건 충족 판정에는 확인할 것이 없다. */
export function conditionSummary(e: Evaluation) {
  const confirmed = e.conditions.filter((c) => c.state === "met" || c.state === "none").length;
  const pending = e.verdict === "needs_check" ? e.conditions.filter((c) => c.state === "needs_check") : [];
  return { confirmed, pending: pending.length, names: [...new Set(pending.map((c) => c.label))] };
}

export function PolicyCard({ e, expandedBy }: { e: Evaluation; expandedBy?: string | undefined }) {
  const { confirmed, pending, names } = conditionSummary(e);
  // AC-05-10: 아직 맞지 않는 정책은 맞춰야 할 조건을 모두 보여준다.
  const reason = e.verdict === "ineligible" ? e.reasons.notMet.join(" · ") : e.reasons.connection[0];
  return (
    <Shell
      base={{ id: e.policyId, title: e.title, category: e.categoryPrimary, benefitText: e.benefitText, recruit: e.recruit }}
      badges={<><VerdictBadge verdict={e.verdict} /><RecruitBadge status={e.recruit.status} /></>}
    >
      {reason && <p data-testid="reason">{reason}</p>}
      {e.verdict !== "ineligible" && (
        <p data-testid="conditions" className="text-[0.875rem]">
          확인된 조건 {confirmed} · 확인할 조건 {pending}
          {names.length > 0 && <> — <strong>{names.join(", ")}</strong></>}
          {e.verdict === "needs_check" && names.length === 0 && " — 공고 전체 조건"}
        </p>
      )}
      {e.reasons.guidance.length > 0 && <p className="hint">{e.reasons.guidance.join(" · ")}</p>}
      {expandedBy && <p className="hint">{expandedBy}</p>}
    </Shell>
  );
}

/** 개인 정보 없이 보는 목록의 카드. 자격 판정을 표시하지 않는다 (UC-09-1). */
export function BrowseCard(base: Base) {
  return <Shell base={base} badges={<RecruitBadge status={base.recruit.status} />} />;
}
