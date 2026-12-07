// 공통 구성 요소: 상태 배지, 안내 상자, 불러오기, 접기.
import type { ReactNode } from "react";
import type { ConditionState, Verdict } from "../domain/eligibility.ts";
import type { Recruit } from "../domain/recruit.ts";
import { Icon, type IconName } from "./Icon.tsx";

function Badge({ tone, icon, children }: { tone: "ok" | "check" | "recruit" | "off"; icon: IconName; children: ReactNode }) {
  return (
    <span className={`badge badge-${tone}`}>
      <Icon name={icon} size={14} />
      {children}
    </span>
  );
}

/** 자격(내 조건)과 모집(지금 신청 가능한지)은 따로 보여준다. */
export function VerdictBadge({ verdict }: { verdict: Verdict }) {
  if (verdict === "eligible") return <Badge tone="ok" icon="check">조건 충족</Badge>;
  if (verdict === "needs_check") return <Badge tone="check" icon="question">추가 확인 필요</Badge>;
  return <Badge tone="off" icon="minus">조건 미충족</Badge>;
}

const RECRUIT_TEXT = { upcoming: "모집 예정", open: "모집 중", always: "상시", closed: "마감", unknown: "모집 여부 확인" };
export function RecruitBadge({ status }: { status: Recruit["status"] }) {
  const active = status === "open" || status === "always" || status === "upcoming";
  return <Badge tone={active ? "recruit" : "off"} icon="clock">{RECRUIT_TEXT[status]}</Badge>;
}

export function ConditionBadge({ state }: { state: ConditionState }) {
  if (state === "met") return <Badge tone="ok" icon="check">충족</Badge>;
  if (state === "none") return <Badge tone="ok" icon="check">제한 없음</Badge>;
  if (state === "unmet") return <Badge tone="off" icon="minus">맞지 않음</Badge>;
  return <Badge tone="check" icon="question">확인 필요</Badge>;
}

export function periodText(r: Pick<Recruit, "status" | "start" | "end">): string {
  if (r.status === "always") return "상시 모집";
  if (r.start && r.end) return `${r.start} ~ ${r.end}`;
  if (r.end) return `${r.end}까지`;
  if (r.start) return `${r.start}부터`;
  return "신청 기간이 확인되지 않았어요";
}

/** 카드용 한 마디 기간. 전체 기간은 상세에서 보여준다. */
export function periodShort(r: Pick<Recruit, "status" | "start" | "end">): string {
  if (r.status === "always") return "상시 모집";
  if (r.status === "upcoming" && r.start) return `${r.start}부터`;
  if (r.end) return `${r.end}까지`;
  return "기간 확인 필요";
}

export function StateBox({ title, children, icon = "info", alert = false }: {
  title: string; children?: ReactNode; icon?: IconName; alert?: boolean;
}) {
  return (
    <div className="card" role={alert ? "alert" : undefined}>
      <span className="tile tile-violet"><Icon name={icon} /></span>
      <h2>{title}</h2>
      {children}
    </div>
  );
}

export function Loading({ message }: { message: string }) {
  return (
    <div role="status" className="flex flex-col gap-3">
      <p className="text-text-muted">{message}</p>
      <div className="skeleton" aria-hidden="true" />
      <div className="skeleton" aria-hidden="true" />
    </div>
  );
}

export function Fold({ title, children, defaultOpen = false }: { title: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details className="fold" open={defaultOpen || undefined}>
      <summary>
        <Icon name="chevron" size={16} />
        <span>{title}</span>
      </summary>
      <div>{children}</div>
    </details>
  );
}
