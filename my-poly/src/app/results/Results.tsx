"use client";
// SC-06 추천 결과 (TK-112). 분류·판정·순서는 서버 매칭 결과를 그대로 쓰고 화면에서 바꾸지 않는다.
import Link from "next/link";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import { ApiErrorBox } from "../../components/ApiErrorBox.tsx";
import { useFind } from "../../components/FindProvider.tsx";
import { Icon } from "../../components/Icon.tsx";
import { PolicyCard } from "../../components/PolicyCard.tsx";
import { HelpNotices } from "../../components/Safety.tsx";
import { Fold, Loading, StateBox } from "../../components/ui.tsx";
import { useApi } from "../../components/useApi.ts";
import type { ExpansionStep } from "../../domain/expansion.ts";
import type { MatchResult } from "../../domain/match.ts";
import { CATEGORIES } from "../../domain/model/common.ts";
import { MAX_ROUNDS } from "../../domain/questions.ts";
import type { Evaluation } from "../../domain/ranking.ts";
import { CATEGORY_SHORT, displayValue, getField, type ProfileDraft, type RegionOption } from "../../shared/find.ts";
import { ruleSummary } from "../../shared/summary.ts";
import { QuestionBox } from "./QuestionBox.tsx";
import { Section } from "./Section.tsx";

type Response = Omit<MatchResult, "excluded"> & { excluded: MatchResult["excluded"]; partial: boolean; isMock: boolean };

const SECTIONS = [
  { id: "A", title: "나에게 딱 맞는 정책", tab: "딱 맞는" },
  { id: "B", title: "확인해 보면 좋은 정책", tab: "확인해 보면" },
  { id: "C", title: "함께 살펴볼 정책", tab: "함께 볼" },
  { id: "D", title: "앞으로 이용할 수 있는 정책", tab: "앞으로" },
] as const;

const GROUP_NAME: Record<string, string> = {
  A: "딱 맞는", B: "확인해 보면", C: "함께 볼", D: "앞으로", other_region: "다른 지역", excluded: "추천에서 빠짐",
};
const pendingCount = (e: Evaluation) =>
  e.verdict === "needs_check" ? e.conditions.filter((c) => c.state === "needs_check").length : 0;

const STEP_TEXT: Record<ExpansionStep, string> = {
  related_category: "관심 분야와 가까운 분야까지 넓혀 찾았어요",
  nationwide: "전국 정책까지 넓혀 찾았어요",
  open_to_other_region: "다른 지역 거주자도 이용할 수 있는 곳이에요",
  general_audience: "청년 전용이 아닌 지원까지 넓혀 찾았어요",
  program_or_center: "청년센터·프로그램까지 넓혀 찾았어요",
  upcoming: "모집 예정까지 넓혀 찾았어요",
};

type Filters = { category: string; region: string; status: string };
const NO_FILTER: Filters = { category: "", region: "", status: "" };
const passes = (f: Filters) => (e: Evaluation) =>
  (!f.category || e.categoryPrimary === f.category) &&
  (!f.region || e.regionScope === f.region) &&
  (!f.status || e.recruit.status === f.status);

const everything = (r: Response) => [
  ...Object.values(r.groups).flat(), ...r.otherRegion, ...Object.values(r.excluded).flat(),
];

function Select({ label, value, onChange, options }: {
  label: string; value: string; onChange: (v: string) => void; options: [string, string][];
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-bold">{label}</label>
      <select id={id} className="field" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">전체</option>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </div>
  );
}

function summaryText(draft: ProfileDraft, regions: RegionOption[]): string {
  const known = (["residenceRegion", "age", "employmentStatus"] as const)
    .filter((f) => getField(draft, f)?.status === "confirmed")
    .map((f) => displayValue(f, getField(draft, f), regions));
  return known.join(" · ") || "아직 확인한 기본 정보가 없어요";
}

export function Results({ regions }: { regions: RegionOption[] }) {
  const { state, update, reset } = useFind();
  const { draft, submitted, rounds, questionsClosed, before, expanded, source, counsel } = state;
  const editHref = source === "counsel" ? "/counsel/review" : "/find?step=4";
  const [filters, setFilters] = useState<Filters>(NO_FILTER);
  const body = submitted ? JSON.stringify({ profile: draft, include: ["excluded"] }) : undefined;
  const { data, error, loading, retry } = useApi<Response>(submitted ? "/api/match" : null, body);
  const notice = useRef<HTMLDivElement>(null);
  const focusNotice = useRef(false);

  // 답을 보낸 뒤에는 달라진 점 안내로 초점을 옮긴다.
  useEffect(() => {
    if (!focusNotice.current || loading || !notice.current) return;
    focusNotice.current = false;
    notice.current.focus();
  }, [data, loading]);

  if (!submitted) {
    return (
      <div className="page">
        <h1>추천 결과</h1>
        <StateBox title="정보를 다시 알려 주세요">
          <p>입력한 정보는 저장하지 않아서, 새로고침하거나 주소로 바로 들어오면 남아 있지 않아요.</p>
          <Link className="btn" href="/find">빠른 정책 찾기</Link>
        </StateBox>
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="page">
        <h1>추천 결과</h1>
        {error ? (
          <ApiErrorBox error={error} onRetry={retry}>
            <Link className="text-link" href={editHref}>입력 확인으로 돌아가기</Link>
          </ApiErrorBox>
        ) : (
          <Loading message="조건을 하나씩 비교하고 있어요" />
        )}
      </div>
    );
  }

  const keep = passes(filters);
  const filtering = Object.values(filters).some(Boolean);
  const recommended = Object.values(data.groups).flat();
  const shown = recommended.filter(keep);
  const expandedBy = new Map(data.expansion.items.map((i) => [i.policyId, STEP_TEXT[i.step]]));
  const widened = data.excluded.lowRelevance.filter((e) => expandedBy.has(e.policyId) && keep(e));
  const changes = before && !loading
    ? everything(data).flatMap((e) => {
        const old = before[e.policyId];
        return old ? [{ e, from: old.group, moved: old.group !== e.group, resolved: pendingCount(e) < old.pending }] : [];
      })
    : null;
  const moved = changes?.filter((c) => c.moved) ?? [];
  const narrowed = changes?.filter((c) => !c.moved && c.resolved).length ?? 0;
  const changeText = !changes ? ""
    : moved.length === 0 ? "다시 비교했어요. 분류가 바뀐 정책은 없어요." : `다시 비교했어요. ${moved.length}건의 분류가 바뀌었어요.`;
  const ask = !questionsClosed && rounds < MAX_ROUNDS && data.questions.length > 0;
  const list = (items: Evaluation[]) => (
    <ul className="cards">
      {items.map((e) => <li key={e.policyId}><PolicyCard e={e} expandedBy={expandedBy.get(e.policyId)} /></li>)}
    </ul>
  );

  /** 추가 질문 자리. 결과를 먼저 보여준 뒤에 둔다. */
  const questionSlot = (
    <div className="flex flex-col gap-3" data-slot="questions">
      {changes && (
        <div ref={notice} tabIndex={-1} className="card" data-testid="changed">
          <p><strong>{changeText}</strong></p>
          {moved.length > 0 && (
            <ul className="list-disc pl-5">
              {moved.slice(0, 5).map(({ e, from }) => (
                <li key={e.policyId}>
                  <Link href={`/policies/${e.policyId}`}>{e.title}</Link>: {GROUP_NAME[from]} → {GROUP_NAME[e.group]}
                </li>
              ))}
            </ul>
          )}
          {moved.length > 5 && <p className="hint">그 밖에 {moved.length - 5}건</p>}
          {narrowed > 0 && <p className="hint">분류는 같지만 확인할 조건이 줄어든 정책 {narrowed}건</p>}
        </div>
      )}
      {before && loading && <p className="card card-question">답을 반영해 다시 비교하고 있어요</p>}
      {ask && !loading && (
        <>
          <QuestionBox
            key={data.questions.map((q) => q.field).join()}
            questions={data.questions} draft={draft} regions={regions} round={rounds}
            onClose={() => update({ questionsClosed: true })}
            onAnswer={(next) => {
              focusNotice.current = true;
              update({
                draft: next, rounds: rounds + 1,
                before: Object.fromEntries(
                  everything(data).map((e) => [e.policyId, { group: e.group, pending: pendingCount(e) }]),
                ),
              });
            }}
          />
          <p className="hint text-center">답하지 않고 아래 정책을 계속 살펴봐도 돼요.</p>
        </>
      )}
    </div>
  );
  // A가 있으면 A 바로 뒤, 없으면 B 일부를 먼저 보여준 뒤에 묻는다. 필터를 바꿔도 자리는 그대로다.
  const questionAfter = data.groups.A.length > 0 ? "A" : "B";

  const openLabels = [...new Set(
    data.groups.B.flatMap((e) => e.conditions.filter((c) => c.state === "needs_check").map((c) => c.label)),
  )].slice(0, 3);
  const emptyText = (id: string) => {
    if (filtering) return <p className="hint">필터에 맞는 정책이 없어요.</p>;
    if (id !== "A") return <p className="hint">여기에 해당하는 정책은 없어요.</p>;
    return (
      <div className="card">
        <p>
          <strong>아직 조건을 모두 확인한 정책은 없어요.</strong>
          {data.groups.B.length > 0 && " 아래 정책은 몇 가지만 확인하면 돼요."}
        </p>
        <p className="hint">
          “딱 맞는 정책”에는 모든 조건이 확인되고 관련성이 높은 정책만 담아요.
          {data.groups.B.length > 0 &&
            ` 아래 ${data.groups.B.length}건은 ${openLabels.length ? `${openLabels.join(", ")} 확인이 남았거나 ` : ""}공고 전체를 아직 검수하지 않았어요.`}
          {data.groups.C.some((e) => e.verdict === "eligible") && " 조건은 맞지만 관심과 거리가 있는 정책은 “함께 살펴볼 정책”에 있어요."}
        </p>
        <div className="flex flex-wrap gap-2">
          <Link className="pill" href={editHref}>정보 더 알려 주기</Link>
          <Link className="pill" href="/explore">다른 분야 둘러보기</Link>
        </div>
      </div>
    );
  };
  const folded = (title: string, items: Evaluation[], note?: string) => {
    const visible = items.filter(keep);
    return visible.length > 0 && (
      <Fold title={`${title} ${visible.length}`}>
        {note && <p className="hint">{note}</p>}
        {list(visible)}
      </Fold>
    );
  };

  return (
    <div className="page page-wide lg:!grid lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start">
      <div className="flex flex-col gap-2 lg:col-span-2">
        <div className="flex flex-wrap justify-between gap-2">
          <Link className="pill" href={editHref}><Icon name="back" size={16} />{source === "counsel" ? "상황 확인" : "입력 확인"}</Link>
          <Link className="pill" href="/" onClick={reset}>처음부터 다시</Link>
        </div>
        <h1 className="text-center">도움이 될 정책 {recommended.length}개를 찾았어요</h1>
        <p className="text-center text-text-muted">
          {summaryText(draft, regions)} <Link className="text-link" href={editHref}>수정</Link>
        </p>
        {recommended.length > 0 && (
          <nav className="tabs justify-center" aria-label="추천 분류">
            {SECTIONS.map((section) => (
              <a key={section.id} href={`#group-${section.id}`}>{section.tab} {data.groups[section.id].filter(keep).length}</a>
            ))}
          </nav>
        )}
        <p className="hint text-center">
          예시 데이터 · 기준일 {data.dataAsOf ?? "확인 불가"} · 새로고침하거나 창을 닫으면 입력과 결과가 사라져요.
        </p>
        <p role="status" className="sr-only">{loading ? "다시 비교하고 있어요" : changeText}</p>
      </div>

      <aside className="flex flex-col gap-3" aria-label="거르기">
        <Fold title="필터">
          <Select label="분야" value={filters.category} onChange={(category) => setFilters({ ...filters, category })}
            options={CATEGORIES.map((c) => [c, CATEGORY_SHORT[c]])} />
          <Select label="지역 조건" value={filters.region} onChange={(region) => setFilters({ ...filters, region })}
            options={[["nationwide", "전국"], ["local", "지역 제한"], ["unknown", "확인 안 됨"]]} />
          <Select label="모집 상태" value={filters.status} onChange={(status) => setFilters({ ...filters, status })}
            options={[["open", "모집 중"], ["always", "상시"], ["upcoming", "모집 예정"], ["unknown", "모집 여부 확인"]]} />
        </Fold>
        {filtering && (
          <button type="button" className="pill" onClick={() => setFilters(NO_FILTER)}>
            필터 지우기 ({shown.length}/{recommended.length}건)
          </button>
        )}
      </aside>

      <div className="flex min-w-0 flex-col gap-4">
        {/* 상담에서 확인한 안전·생계 안내는 정책보다 위에 둔다. */}
        {counsel.crisis && <HelpNotices crisis={counsel.crisis} />}
        {source === "counsel" && (
          <section className="card" aria-labelledby="summary-title" style={{ background: "var(--color-accent-warm)" }}>
            <h2 id="summary-title">정리한 내용 (규칙으로 작성)</h2>
            <p data-testid="summary">{ruleSummary(data)}</p>
          </section>
        )}
        {data.partial && <StateBox title="일부 정보를 불러오지 못했어요"><p>결과가 전체가 아닐 수 있어요.</p></StateBox>}
        {recommended.length === 0 && (
          <>
            <StateBox title="지금 확인된 정책 중에는 딱 맞는 게 없었어요">
              <p>예시 데이터 기준일 {data.dataAsOf ?? "확인 불가"}. 받을 수 있는 정책이 없다는 뜻은 아니에요.</p>
              <Link className="btn" href={editHref}>정보 수정하기</Link>
              <Link className="text-link" href="/explore">분야별로 둘러보기</Link>
            </StateBox>
            {questionSlot}
          </>
        )}
        {filtering && shown.length === 0 && recommended.length > 0 && (
          <StateBox title="필터에 맞는 정책이 없어요">
            <p>필터를 지우면 {recommended.length}건을 볼 수 있어요.</p>
            <button type="button" className="btn" onClick={() => setFilters(NO_FILTER)}>필터 지우기</button>
          </StateBox>
        )}

        {recommended.length > 0 && SECTIONS.map((section) => (
          <Fragment key={section.id}>
            <Section id={section.id} title={section.title} items={data.groups[section.id].filter(keep)}
              expanded={!!expanded[section.id]}
              onToggle={(open) => update({ expanded: { ...expanded, [section.id]: open } })}
              expandedBy={expandedBy} empty={emptyText(section.id)} />
            {section.id === questionAfter && questionSlot}
          </Fragment>
        ))}

        {folded("다른 지역의 지원 기회도 살펴보세요", data.otherRegion, "거주 요건이 확인되지 않았어요. 공식 공고에서 확인해 주세요.")}
        {data.expansion.shortage && <p className="hint">{data.expansion.shortage.message}</p>}
        {widened.length > 0 && (
          <Fold title={`조금 더 넓혀 본 정책 ${widened.length}`}>{list(widened)}</Fold>
        )}
        {folded("조건이 맞지 않는 정책", data.excluded.ineligible)}
        {folded("마감된 정책", data.excluded.closed, "신청이 마감됐어요. 다음 일정은 확인되지 않았어요.")}
        <p className="hint text-center">{data.notice}</p>
      </div>
    </div>
  );
}
