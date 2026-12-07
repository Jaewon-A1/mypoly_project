// 모집 상태 (policy-processing 6절). 저장하지 않고 조회할 때 계산한다.
import type { ApplyInfo } from "./model/policy.ts";

export type RecruitStatus = "upcoming" | "open" | "always" | "closed" | "unknown";
export type RecruitNotice = "may_close_early" | "check_official" | "source_conflict";
export type Recruit = { status: RecruitStatus; notices: RecruitNotice[]; start: string | null; end: string | null };

/** Asia/Seoul 기준 날짜와 시각 */
export type Now = { date: string; time: string };

export function seoulNow(at: Date = new Date()): Now {
  const iso = new Date(at.getTime() + 9 * 3600_000).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

export function computeRecruit(a: ApplyInfo, now: Now): Recruit {
  const end = a.extendedEnd ?? a.end;
  const make = (status: RecruitStatus, ...notices: RecruitNotice[]): Recruit => ({ status, notices, start: a.start, end });
  const early: RecruitNotice[] = a.firstCome || a.budgetLimited ? ["may_close_early"] : [];
  const past = end !== null && (now.date > end || (now.date === end && a.endTime !== null && now.time > a.endTime));

  if (a.periodType === "closed") {
    // 마감 코드인데 종료일이 남아 있으면 어느 쪽이 맞는지 알 수 없다.
    return end !== null && !past ? make("unknown", "source_conflict", "check_official") : make("closed");
  }
  if (a.periodType === "always") return make("always", ...early);
  if (a.start && end && a.start > end) return make("unknown", "check_official");
  if (a.start && now.date < a.start) return make("upcoming", ...early);
  if (past) {
    return a.extensionMentioned && !a.extendedEnd ? make("unknown", "check_official") : make("closed");
  }
  if (a.periodType === "fixed" && a.start && end) return make("open", ...early);
  // 날짜 없이 "예산 소진 시까지", 여러 회차 서술 등
  return make("unknown", "check_official");
}
