"use client";
// SC-07 정책 상세 (TK-113). 값이 없으면 "확인되지 않았어요"로 보여주고 만들지 않는다.
import Link from "next/link";
import type { ReactNode } from "react";
import { ApiErrorBox } from "../../../components/ApiErrorBox.tsx";
import { useFind } from "../../../components/FindProvider.tsx";
import { CategoryTile, Icon } from "../../../components/Icon.tsx";
import { ConditionBadge, Loading, periodText, RecruitBadge, StateBox, VerdictBadge } from "../../../components/ui.tsx";
import { useApi } from "../../../components/useApi.ts";
import type { MatchResult } from "../../../domain/match.ts";
import { CATEGORY_LABEL, type Category } from "../../../domain/model/common.ts";
import type { Recruit } from "../../../domain/recruit.ts";

type Condition = {
  id: string; label: string; role: "required" | "exclusions"; constraintState: string;
  originalText: string | null; verificationLevel: number; anomaly: string;
};
type PolicyDetail = {
  id: string; isMock: boolean; title: string; summary: string | null; benefitText: string | null;
  categoryPrimary: Category; operatorName: string | null; contact: string | null; applyMethod: string | null;
  documents: string | null; sourceUrl: string; applyUrl: string | null; verifiedAt: string; recruit: Recruit;
  conditions: Condition[]; notice: string;
  verification: { completeness: string; anomaly: string; reviewStatus: string; reviewedAt: string | null };
};

const UNKNOWN = "확인되지 않았어요";
const NOTICE =
  "마이폴리는 공식 정책 정보를 바탕으로 맞춤형 정책을 안내하는 독립 서비스입니다. 정부·지자체의 공식 서비스가 아니며, 최종 신청 자격과 세부 사항은 해당 정책의 운영기관에서 확인해 주세요.";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function verificationText(v: PolicyDetail["verification"]): string {
  if (v.anomaly === "conflict") return "출처 정보가 서로 달라 확인이 필요해요";
  if (v.anomaly !== "none") return "최신 정보인지 확인이 필요해요";
  if (v.reviewStatus === "done" && v.completeness === "complete") return `전체 조건 검수 완료 (${v.reviewedAt ?? "날짜 미상"})`;
  if (v.reviewStatus === "needs_rereview") return "원문이 바뀌어 다시 검수해야 해요";
  return "아직 전체 조건을 검수하지 않았어요";
}

/** 판정에 쓸 수 없는 조건은 원문만 보여주고 확정처럼 표시하지 않는다 (UC-07-6). */
function Original({ text, verified }: { text: string | null; verified: boolean }) {
  return (
    <p className="hint">
      원문: {text ?? UNKNOWN}
      {!verified && " (검수 전이라 확정된 조건이 아니에요)"}
    </p>
  );
}

function conditionText(list: Condition[]) {
  if (list.length === 0) return <p>등록된 조건이 없어요. 공식 공고를 확인해 주세요.</p>;
  return (
    <ul className="flex list-disc flex-col gap-2 pl-5">
      {list.map((c) => (
        <li key={c.id}>
          <strong>{c.label}</strong>
          <Original text={c.originalText} verified={c.verificationLevel === 4 && c.anomaly === "none"} />
        </li>
      ))}
    </ul>
  );
}

export function Detail({ id }: { id: string }) {
  const { state } = useFind();
  const policy = useApi<PolicyDetail>(`/api/policies/${encodeURIComponent(id)}`);
  const body = state.submitted ? JSON.stringify({ profile: state.draft, policyIds: [id], include: ["excluded"] }) : undefined;
  const result = useApi<MatchResult>(state.submitted ? "/api/match" : null, body);
  const p = policy.data;

  if (policy.error === "not_found") {
    return (
      <div className="page page-detail">
        <h1>정책을 찾을 수 없어요</h1>
        <StateBox title="삭제되었거나 주소가 잘못되었을 수 있어요">
          <Link className="btn" href="/explore">분야별 정책 보기</Link>
        </StateBox>
      </div>
    );
  }
  if (policy.error || !p) {
    return (
      <div className="page page-detail">
        <h1>정책 상세</h1>
        {policy.error ? <ApiErrorBox error={policy.error} onRetry={policy.retry} /> : <Loading message="정책 정보를 불러오고 있어요" />}
      </div>
    );
  }

  const evaluation = result.data
    ? [...Object.values(result.data.groups).flat(), ...result.data.otherRegion, ...Object.values(result.data.excluded ?? {}).flat()]
        .find((e) => e.policyId === id)
    : undefined;
  const required = p.conditions.filter((c) => c.role === "required");
  const exclusions = p.conditions.filter((c) => c.role === "exclusions");
  const closed = p.recruit.status === "closed";

  return (
    <article className="page page-detail">
      <Link className="pill self-start" href={state.submitted ? "/results" : `/explore?category=${p.categoryPrimary}`}>
        <Icon name="back" size={16} />{state.submitted ? "추천 결과" : "목록"}
      </Link>
      {closed && (
        <StateBox title="신청이 마감됐어요">
          <p>다음 일정은 확인되지 않았어요.</p>
          <Link className="text-link" href={`/explore?category=${p.categoryPrimary}`}>비슷한 분야 보기</Link>
        </StateBox>
      )}
      <div className="flex items-center gap-3">
        <CategoryTile category={p.categoryPrimary} />
        <p className="text-text-muted">{CATEGORY_LABEL[p.categoryPrimary]}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {evaluation && <VerdictBadge verdict={evaluation.verdict} />}
        <RecruitBadge status={p.recruit.status} />
      </div>
      <h1>{p.title}</h1>
      <p>{p.summary ?? UNKNOWN}</p>

      <Section title="한눈에">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="text-text-muted">지원</dt><dd>{p.benefitText ?? UNKNOWN}</dd>
          <dt className="text-text-muted">신청 기간</dt><dd>{periodText(p.recruit)}</dd>
          <dt className="text-text-muted">대상</dt>
          <dd>{required.map((c) => c.originalText ?? c.label).join(" · ") || UNKNOWN}</dd>
        </dl>
        {p.recruit.notices.includes("may_close_early") && <p className="hint">조기 마감될 수 있어요.</p>}
        {p.recruit.status === "unknown" && <p className="hint">모집 여부를 공식 안내에서 확인해 주세요.</p>}
      </Section>

      <Section title="내 조건 확인">
        {!state.submitted ? (
          <>
            <p>내 정보를 알려 주면 조건별로 비교해 드려요.</p>
            <Link className="btn" href="/find">내 조건 확인하기</Link>
          </>
        ) : result.error ? (
          <ApiErrorBox error={result.error} onRetry={result.retry} />
        ) : !evaluation ? (
          <Loading message="조건을 비교하고 있어요" />
        ) : (
          <>
            <ul className="flex list-none flex-col gap-3 p-0">
              {evaluation.conditions.map((c) => (
                <li key={c.conditionId} data-condition={c.conditionId} data-state={c.state}>
                  <div className="flex items-center justify-between gap-2">
                    <strong>{c.label}</strong>
                    <ConditionBadge state={c.state} />
                  </div>
                  <Original text={c.originalText} verified={c.state !== "needs_check" || c.verificationLevel === 4} />
                </li>
              ))}
            </ul>
            {(
              [
                ["추천한 이유", evaluation.reasons.connection],
                ["추가 확인이 필요한 것", evaluation.reasons.toCheck],
                ["맞지 않는 조건", evaluation.reasons.notMet],
                ["알아 두세요", evaluation.reasons.guidance],
              ] as const
            ).map(([title, lines]) => lines.length > 0 && (
              <div key={title}>
                <h3 className="!text-[0.9375rem]">{title}</h3>
                <ul className="list-disc pl-5">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
              </div>
            ))}
          </>
        )}
      </Section>

      <Section title="신청 자격">{conditionText(required)}</Section>
      <Section title="제외 대상">{exclusions.length ? conditionText(exclusions) : <p>등록된 제외 조건이 없어요.</p>}</Section>
      <Section title="신청 방법"><p>{p.applyMethod ?? UNKNOWN}</p></Section>
      <Section title="필요 서류"><p>{p.documents ?? UNKNOWN}</p></Section>
      <Section title="담당 기관·문의처">
        <p>운영기관: {p.operatorName ?? UNKNOWN}</p>
        <p>문의처: {p.contact ?? UNKNOWN}</p>
        {p.isMock && <p className="hint">가상의 기관이에요. 실제 기관이 아니에요.</p>}
      </Section>
      <Section title="데이터 출처와 검증 상태">
        {p.isMock ? (
          <p>출처: 예시 데이터 (실제 공식 출처가 아니에요)</p>
        ) : (
          <a className="text-link" href={p.sourceUrl} target="_blank" rel="noopener noreferrer">공식 출처 보기 (외부 사이트)</a>
        )}
        <p>검증 상태: {verificationText(p.verification)}</p>
        <p>정보 확인일: {p.verifiedAt}</p>
      </Section>
      <p className="hint">{NOTICE}</p>

      {/* 누를 수 있는 신청 링크가 있을 때만 하단에 고정한다. */}
      <div className={`flex flex-col gap-2 ${!p.isMock && (p.applyUrl || closed) ? "sticky-action" : ""}`}>
        {p.isMock ? (
          <>
            <button type="button" className="btn" disabled>가상 정책이라 신청할 수 없어요</button>
            <p className="hint text-center">실제 서비스에서는 이 자리에서 공식 신청 페이지로 이동해요.</p>
          </>
        ) : p.applyUrl || closed ? (
          <>
            <p className="hint text-center">{p.notice} 외부 사이트로 이동해요.</p>
            <a className="btn" href={(closed ? p.sourceUrl : p.applyUrl)!} target="_blank" rel="noopener noreferrer">
              {closed ? "공식 안내 보기" : "공식 신청 홈페이지"}
            </a>
          </>
        ) : (
          <p className="text-center">온라인 신청 링크가 없어요. 위의 신청 방법을 확인해 주세요.</p>
        )}
      </div>
    </article>
  );
}
