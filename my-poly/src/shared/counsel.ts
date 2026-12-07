// AI 상담의 분석 결과 형식과, 사용자 확인을 거쳐 표준 프로필로 옮기는 순수 함수.
// AI 추출값은 확인 전까지 자격 판정에 쓰이지 않는다.
import type { Category } from "../domain/model/common.ts";
import { answer, type FieldName, getField, type ProfileDraft } from "./find.ts";

/** 서술에서 추출할 수 있는 항목. 민감정보는 추출 대상이 아니다. */
export const EXTRACTABLE = [
  "age", "residenceRegion", "employmentStatus", "workTypes", "jobSeeking", "startupPreparing",
  "enrollmentStatus", "enrollmentLevel", "highestEducation", "housingType", "personalIncome", "householdIncome",
] as const satisfies readonly FieldName[];
export type Extractable = (typeof EXTRACTABLE)[number];

export const MAX_TEXT = 2000;
/** 상담당 분석 요청 상한 (ai-counseling 8.6). 서버에 상태가 없어 화면에서만 센다. 비용 방어 수단이 아니다. */
export const MAX_CALLS = 8;
export const NOTICE_VERSION = "mock-2026-12-07.1";

export type Fact = { field: Extractable; value: unknown; quote: string; needsConfirmation: boolean };
export type Analysis = {
  facts: Fact[];
  /** 값이 서로 어긋나 사용자가 골라야 하는 항목 */
  conflicts: { field: Extractable; options: { value: unknown; quote: string }[] }[];
  /** 사용자가 직접 말한 관심·목표 */
  interests: Category[];
  goals: string[];
  /** AI가 짐작한 지원 필요. 자격 판정에 쓰지 않는다. */
  inferredNeeds: { category: Category; quote: string | null }[];
  plannedChanges: string[];
  concerns: string[];
};

export type Decision = { choice: "accept" | "edit" | "delete"; value?: unknown };

export type Review = {
  /** 항목별 사용자의 선택. 없으면 아직 아무것도 하지 않은 것 */
  fields: Partial<Record<Extractable, Decision>>;
  interests: Category[];
  goals: string[];
  /** 짐작 중 남겨 둔 것 */
  needs: Category[];
};

export const startReview = (a: Analysis): Review => ({
  fields: {},
  interests: a.interests,
  goals: a.goals,
  needs: a.inferredNeeds.map((n) => n.category).filter((c) => !a.interests.includes(c)),
});

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** 이미 직접 입력해 둔 값과 서술이 다르면 덮어쓰지 않고 충돌로 만든다 (AC-12-4). */
export function mergeWithDraft(a: Analysis, draft: ProfileDraft): Analysis {
  const facts: Fact[] = [];
  const conflicts = [...a.conflicts];
  for (const fact of a.facts) {
    const existing = getField(draft, fact.field);
    if (existing?.status !== "confirmed") facts.push(fact);
    else if (!same(existing.value, fact.value)) {
      conflicts.push({
        field: fact.field,
        options: [{ value: existing.value, quote: "앞서 직접 입력한 값" }, { value: fact.value, quote: fact.quote }],
      });
    }
  }
  return { ...a, facts, conflicts };
}

/**
 * "이대로 추천 받기"를 눌렀을 때의 프로필.
 * 보이는 사실은 확정하되, 따로 확인이 필요한 값(만 나이, 소득 기준)은 사용자가 확인해야 확정한다.
 * 고르지 않은 충돌은 충돌로 남는다.
 */
export function confirmReview(draft: ProfileDraft, a: Analysis, review: Review): ProfileDraft {
  let next: ProfileDraft = draft;
  const set = (field: Extractable, value: unknown) => {
    next = answer(next, field, value, "answer");
  };
  const mark = (field: Extractable, status: "unconfirmed" | "conflict", value?: unknown) => {
    const entry = status === "conflict" ? { status } : { status, origin: "text" as const, value };
    next = { ...next, [field]: entry } as ProfileDraft;
  };
  for (const fact of a.facts) {
    const d = review.fields[fact.field];
    if (d?.choice === "delete") continue;
    if (d?.choice === "edit") set(fact.field, d.value);
    else if (d?.choice === "accept" || !fact.needsConfirmation) set(fact.field, fact.value);
    else mark(fact.field, "unconfirmed", fact.value);
  }
  for (const c of a.conflicts) {
    const d = review.fields[c.field];
    if (d?.choice === "edit" || d?.choice === "accept") set(c.field, d.value);
    else if (d?.choice === "delete") set(c.field, undefined);
    else mark(c.field, "conflict");
  }
  // 분석에 없던 항목을 사용자가 직접 채운 경우
  for (const [field, d] of Object.entries(review.fields) as [Extractable, Decision][]) {
    const known = a.facts.some((f) => f.field === field) || a.conflicts.some((c) => c.field === field);
    if (!known && d.choice === "edit") set(field, d.value);
  }
  return {
    ...next,
    interests: review.interests,
    goals: review.goals as NonNullable<ProfileDraft["goals"]>,
    inferredNeeds: review.needs,
    plannedChanges: a.plannedChanges as NonNullable<ProfileDraft["plannedChanges"]>,
  };
}
