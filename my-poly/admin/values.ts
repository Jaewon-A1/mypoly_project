// 조건 값(JSON)과 입력칸·우리말 설명 사이의 변환. 값의 원본 형식은 src/domain/model의 Zod 스키마다.
// 입력칸으로 그대로 옮길 수 없는 값은 바꾸지 않고 고급(JSON) 편집으로 남긴다.
import {
  EMPLOYMENT_STATUS, ENROLLMENT_LEVEL, ENROLLMENT_STATUS, HIGHEST_EDUCATION, HOUSEHOLD_TYPES, HOUSING_TYPES, MARITAL_STATUS,
  REGION_BASIS, SENSITIVE_KEYS, WORK_TYPES,
} from "../src/domain/model/common.ts";

export type Field =
  | { key: string; label: string; type: "int" }
  | { key: string; label: string; type: "choice"; options: Record<string, string>; fallback?: string }
  | { key: string; label: string; type: "many"; options: Record<string, string> }
  /** 지정 안 함 / 예 / 아니요 를 구분한다. */
  | { key: string; label: string; type: "flag" };

export type FormState = Record<string, string | string[]>;

const named = <K extends string>(keys: readonly K[], names: Record<K, string>) => Object.fromEntries(keys.map((k) => [k, names[k]]));
const REGION_BASIS_NAME = named(REGION_BASIS, { residence: "거주", workplace: "근무", school: "학교", business: "사업장" });
const OWNER = { personal: "개인", household: "가구" };

export function fieldsFor(kind: string, regions: Record<string, string>): Field[] {
  const choice = (key: string, label: string, options: Record<string, string>, fallback?: string): Field => ({ key, label, type: "choice", options, fallback });
  const many = (key: string, label: string, options: Record<string, string>): Field => ({ key, label, type: "many", options });
  const int = (key: string, label: string): Field => ({ key, label, type: "int" });
  const flag = (key: string, label: string): Field => ({ key, label, type: "flag" });
  switch (kind) {
    case "age": return [int("min", "최소 연령(만)"), int("max", "최대 연령(만)"), choice("basis", "나이 기준", { full_age: "만 나이", birth_year: "출생 연도", reference_date: "기준일" }, "full_age"), int("extendedMax", "병역 등으로 늘 때의 최대 연령")];
    case "region": return [choice("basis", "지역 기준", REGION_BASIS_NAME, "residence"), choice("scope", "범위", { restricted: "특정 지역", nationwide: "전국", unknown: "알 수 없음" }, "restricted"), many("regionCodes", "지역 (특정 지역일 때)", regions), int("minResidenceMonths", "최소 거주 개월")];
    case "employment": return [many("employmentStatus", "취업 상태", named(EMPLOYMENT_STATUS, { working: "일하는 중", not_working: "일하지 않음" })), many("workTypes", "근로 형태", named(WORK_TYPES, { regular: "정규직", fixed_term: "기간제", part_time: "단시간", daily: "일용", freelancer: "프리랜서", self_employed: "자영업", farming: "농어업" })), flag("jobSeeking", "구직 중"), flag("startupPreparing", "창업 준비 중")];
    case "education": return [many("highestEducation", "최종 학력", named(HIGHEST_EDUCATION, { below_high_school: "고졸 미만", high_school: "고졸", associate: "전문대졸", bachelor: "대졸", graduate_degree: "대학원졸" })), many("enrollmentStatus", "학적 상태", named(ENROLLMENT_STATUS, { enrolled: "재학", on_leave: "휴학", expected_graduation: "졸업 예정", not_enrolled: "다니지 않음" })), many("enrollmentLevel", "학교급", named(ENROLLMENT_LEVEL, { high_school: "고등학교", university: "대학", graduate_school: "대학원" }))];
    case "income": return [choice("basis", "누구의 소득", OWNER, "household"), choice("method", "비교 방식", { amount: "금액(원)", median_ratio: "기준 중위소득 비율(%)", health_premium: "건강보험료(원)" }, "amount"), int("min", "최소"), choice("minInclusive", "최소값 포함", { true: "이상(포함)", false: "초과(미포함)" }, "true"), int("max", "최대"), choice("maxInclusive", "최대값 포함", { true: "이하(포함)", false: "미만(미포함)" }, "true"), choice("period", "기간 (금액일 때 필요)", { "": "지정 안 함", monthly: "월", annual: "연" }), choice("taxBasis", "산정 기준", { pre_tax: "세전", after_tax: "세후", recognized: "소득인정액" }, "pre_tax"), int("year", "기준 중위소득 연도")];
    case "asset": return [choice("basis", "누구의 자산", OWNER, "household"), int("max", "최대 금액(원)")];
    case "household": return [int("sizeMin", "최소 가구원 수"), int("sizeMax", "최대 가구원 수"), many("types", "가구 형태", named(HOUSEHOLD_TYPES, { single: "1인 가구", with_parents: "부모와 거주", couple: "부부", with_children: "자녀 있음", other: "기타" })), many("maritalStatus", "혼인 상태", named(MARITAL_STATUS, { single: "미혼", married: "기혼" }))];
    case "housing": return [many("types", "주거 형태", named(HOUSING_TYPES, { monthly_rent: "월세", deposit_lease: "전세", owned: "자가", family_home: "가족 집", dormitory: "기숙사", other: "기타" })), flag("noHome", "무주택")];
    case "other": return [choice("sensitiveKey", "민감 조건 (직접 확인 필요)", named(SENSITIVE_KEYS, { disability: "장애", health: "건강", basic_livelihood: "기초생활수급", single_parent: "한부모" }))];
    default: return [];
  }
}

const BOOLEAN_CHOICES = new Set(["minInclusive", "maxInclusive"]);

/** 입력칸으로 손실 없이 옮길 수 있으면 상태를, 아니면 null */
export function toForm(fields: Field[], value: unknown): FormState | null {
  if (value !== null && (typeof value !== "object" || Array.isArray(value))) return null;
  const rest = { ...(value as Record<string, unknown> | null) };
  const state: FormState = {};
  for (const f of fields) {
    const v = rest[f.key];
    delete rest[f.key];
    if (f.type === "many") {
      if (v !== undefined && (!Array.isArray(v) || v.some((x) => typeof x !== "string" || !(x in f.options)) || new Set(v).size !== v.length)) return null;
      state[f.key] = (v as string[] | undefined) ?? [];
    } else if (f.type === "int") {
      if (v !== undefined && !Number.isSafeInteger(v)) return null;
      state[f.key] = v === undefined ? "" : String(v);
    } else if (f.type === "flag") {
      if (v !== undefined && typeof v !== "boolean") return null;
      state[f.key] = v === undefined ? "" : String(v);
    } else {
      if (v !== undefined && !(String(v) in f.options)) return null;
      state[f.key] = v === undefined ? (f.fallback ?? Object.keys(f.options)[0] ?? "") : String(v);
    }
  }
  // 모르는 항목이 있으면 버리지 않고 고급 편집으로 둔다.
  return Object.keys(rest).length ? null : state;
}

/** 입력칸 → JSON 문자열. 아무것도 적지 않았으면 빈 문자열(값 없음). 0은 값이다. */
export function fromForm(fields: Field[], state: FormState): string {
  const value: Record<string, unknown> = {};
  let filled = false;
  for (const f of fields) {
    const v = state[f.key];
    if (f.type === "many") {
      const list = (v as string[] | undefined) ?? [];
      if (list.length || f.key === "regionCodes") value[f.key] = list;
      if (list.length) filled = true;
    } else if (f.type === "int") {
      const text = ((v as string | undefined) ?? "").trim();
      if (!text) continue;
      // 숫자가 아니면 그대로 보내 서버가 거절하게 한다. 조용히 버리지 않는다.
      value[f.key] = /^-?\d+$/.test(text) ? Number(text) : text;
      filled = true;
    } else if (f.type === "flag") {
      if (!v) continue;
      value[f.key] = v === "true";
      filled = true;
    } else if (v) {
      value[f.key] = BOOLEAN_CHOICES.has(f.key) ? v === "true" : v;
      // 기본값이 없는 선택(민감 조건)은 고른 것 자체가 입력이다.
      if (f.fallback === undefined) filled = true;
    }
  }
  // 범위만 고른 지역 조건(전국·알 수 없음)도 값이다.
  if (value.scope && value.scope !== "restricted") filled = true;
  return filled ? JSON.stringify(value) : "";
}

const won = (n: number) => (n >= 10_000 && n % 10_000 === 0 ? `${(n / 10_000).toLocaleString("ko-KR")}만 원` : `${n.toLocaleString("ko-KR")}원`);

/** 우리말 설명. 옮길 수 없는 값은 JSON을 그대로 보여준다. */
export function describeValue(kind: string, value: unknown, state: string, regions: Record<string, string>): string {
  if (state === "none") return "제한 없음 (원문에서 확인)";
  const empty = state === "unknown" ? "정보 없음 (제한이 없다는 뜻이 아님)" : "값 없음 · 확인 필요";
  if (value === null || value === undefined) return empty;
  const fields = fieldsFor(kind, regions);
  const form = toForm(fields, value);
  if (!form) return JSON.stringify(value);
  const v = value as Record<string, number | boolean | string | string[] | undefined>;
  const names = (key: string) => ((v[key] as string[] | undefined) ?? []).map((x) => (fields.find((f) => f.key === key) as { options: Record<string, string> }).options[x]).join("·");
  const name = (key: string) => (fields.find((f) => f.key === key) as { options: Record<string, string> }).options[String(v[key] ?? form[key])];
  const range = (min: unknown, max: unknown, unit: (n: number) => string, includeMin = true, includeMax = true) =>
    [min !== undefined && `${unit(min as number)} ${includeMin ? "이상" : "초과"}`, max !== undefined && `${unit(max as number)} ${includeMax ? "이하" : "미만"}`].filter(Boolean).join(" ");
  const flags = (pairs: [string, string][]) => pairs.filter(([k]) => v[k] !== undefined).map(([k, text]) => (v[k] ? text : `${text} 아님`));
  switch (kind) {
    case "age": return `${name("basis")} ${range(v.min, v.max, (n) => `${n}세`)}${v.extendedMax !== undefined ? ` (사유에 따라 ${v.extendedMax}세까지)` : ""}`;
    case "region": {
      if (v.scope === "nationwide") return `${name("basis")} 기준 · 전국`;
      if (v.scope !== "restricted") return `${name("basis")} 기준 · 지역 범위 알 수 없음`;
      return `${names("regionCodes")} ${name("basis")}${v.minResidenceMonths !== undefined ? ` (${v.minResidenceMonths}개월 이상)` : ""}`;
    }
    case "employment": return [names("employmentStatus"), names("workTypes") && `근로 형태 ${names("workTypes")}`, ...flags([["jobSeeking", "구직 중"], ["startupPreparing", "창업 준비 중"]])].filter(Boolean).join(", ");
    case "education": return [names("highestEducation"), names("enrollmentLevel"), names("enrollmentStatus")].filter(Boolean).join(" · ");
    case "income": {
      const unit = v.method === "median_ratio" ? (n: number) => `${n}%` : won;
      const period = v.period === "monthly" ? "월 " : v.period === "annual" ? "연 " : "";
      const what = v.method === "median_ratio" ? `${v.year ?? "연도 미확인"}년 기준 중위소득` : v.method === "health_premium" ? "건강보험료" : "소득";
      return `${name("basis")} ${period}${what} ${range(v.min, v.max, unit, v.minInclusive !== false, v.maxInclusive !== false)}${v.taxBasis && v.taxBasis !== "pre_tax" ? ` (${name("taxBasis")})` : ""}`;
    }
    case "asset": return `${name("basis")} 자산 ${won(v.max as number)} 이하`;
    case "household": return [(v.sizeMin !== undefined || v.sizeMax !== undefined) && `가구원 ${range(v.sizeMin, v.sizeMax, (n) => `${n}명`)}`, names("types"), names("maritalStatus")].filter(Boolean).join(", ");
    case "housing": return [names("types"), ...flags([["noHome", "무주택"]])].filter(Boolean).join(", ");
    case "other": return `${name("sensitiveKey")} (본인이 직접 확인)`;
    default: return JSON.stringify(value);
  }
}
