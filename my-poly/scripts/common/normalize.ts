// 출처와 무관한 공통 정규화 (specs/data-schema.md). 출처별 모듈은 이 타입으로 변환한다.

export type ConstraintState = "none" | "specified" | "text_only" | "unknown";

export type Condition = {
  kind: "age" | "residence" | "income" | "household" | "employment" | "education" | "other" | "exclusion";
  constraintState: ConstraintState;
  value?: Record<string, unknown>;
  originalText: string | null;
  structuredBy: "source";
  sensitive?: boolean;
  /** 원본 값의 뜻이 공식 확인되지 않음. 값은 참고로만 보관한다 (D-33). */
  assumed?: boolean;
};

/** 충족·미충족 판정의 근거로 쓸 수 있는 조건인가. */
export function usableForVerdict(c: Condition): boolean {
  return !c.assumed && (c.constraintState === "specified" || c.constraintState === "none");
}

export type ApplyPeriod = {
  type: "fixed" | "always" | "closed" | "unknown";
  start: string | null; // YYYY-MM-DD
  end: string | null;
  text: string | null;
};

export type RecruitStatus = "upcoming" | "open" | "always" | "closed" | "unknown";

export type NormalizedPolicy = {
  sourceId: string;
  externalId: string;
  title: string;
  summary: string | null;
  benefitText: string | null;
  categoryPrimary: string;
  applyPeriod: ApplyPeriod;
  applyMethod: string | null;
  documents: string | null;
  operatorName: string | null;
  supervisorName: string | null;
  contact: string | null;
  sourceUrl: string | null;
  applyUrl: string | null;
  sourceUpdatedAt: string | null;
  conditions: Condition[];
  completeness: "partial";
  publishState: "published" | "held";
  flags: string[];
  dedupKey: string;
};

export function text(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/\r\n?/g, "\n").trim();
  return t === "" ? null : t;
}

/** "제한 없음"을 뜻하는 정해진 문구만 인정한다. 그 밖의 안내 문구는 제한 없음이 아니다. */
export function isNoRestrictionText(t: string): boolean {
  return /^(해당\s*(사항\s*)?없음|제한\s*없음)\.?$/.test(t.trim());
}

/** YYYYMMDD → YYYY-MM-DD. 존재하지 않는 날짜는 null. */
export function parseYmd(v: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const [, y, mo, d] = m;
  const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  if (date.getUTCMonth() !== Number(mo) - 1 || date.getUTCDate() !== Number(d)) return null;
  return `${y}-${mo}-${d}`;
}

/** http/https만 허용한다. 스킴이 없으면 추측해 붙이지 않는다. */
export function safeUrl(v: unknown): string | null {
  const t = text(v);
  if (!t || !/^https?:\/\//i.test(t)) return null;
  try {
    return new URL(t).href;
  } catch {
    return null;
  }
}

/** today는 Asia/Seoul 기준 YYYY-MM-DD. 모집 상태는 저장하지 않고 조회할 때 계산한다. */
export function recruitStatus(p: ApplyPeriod, today: string): RecruitStatus {
  if (p.type === "always") return "always";
  if (p.type === "closed") return "closed";
  if (p.type !== "fixed" || !p.start || !p.end) return "unknown";
  if (today < p.start) return "upcoming";
  return today <= p.end ? "open" : "closed";
}

export function dedupKey(parts: (string | null | undefined)[]): string {
  return parts.map((p) => (p ?? "").replace(/\s+/g, "").toLowerCase()).join("|");
}

/** 같은 출처·원본 ID는 하나로 본다. 뒤에 온 기록이 갱신본이다. */
export function uniqueByExternalId(list: NormalizedPolicy[]): NormalizedPolicy[] {
  return [...new Map(list.map((p) => [`${p.sourceId}:${p.externalId}`, p])).values()];
}
