// 온통청년 원본 → 공통 구조. 판단할 수 없으면 "제한 없음"이 아니라 unknown/text_only로 둔다.
// 필드별 근거: docs/youth-policy-api-analysis.md
import {
  type ApplyPeriod, type Condition, type NormalizedPolicy,
  dedupKey, isNoRestrictionText, parseYmd, safeUrl, text,
} from "../../src/ingestion/normalize.ts";
import type { PolicyRecord } from "./client.ts";

const JOB: Record<string, string> = {
  "0013001": "재직자", "0013002": "자영업자", "0013003": "미취업자", "0013004": "프리랜서",
  "0013005": "일용근로자", "0013006": "(예비)창업자", "0013007": "단기근로자", "0013008": "영농종사자",
};
const SCHOOL: Record<string, string> = {
  "0049001": "고졸 미만", "0049002": "고교 재학", "0049003": "고졸 예정", "0049004": "고교 졸업",
  "0049005": "대학 재학", "0049006": "대졸 예정", "0049007": "대학 졸업", "0049008": "석·박사",
};
const SPECIAL: Record<string, string> = {
  "0014001": "중소기업", "0014002": "여성", "0014003": "기초생활수급자", "0014004": "한부모가정",
  "0014005": "장애인", "0014006": "농업인", "0014007": "군인", "0014008": "지역인재",
};
const SENSITIVE_SPECIAL = ["0014003", "0014004", "0014005"];

const CATEGORY: Record<string, string> = {
  "취업": "일자리 및 취업", "재직자": "일자리 및 취업", "창업": "창업",
  "주택 및 거주지": "주거", "기숙사": "주거", "전월세 및 주거급여 지원": "주거",
  "취약계층 및 금융지원": "금융 및 자산 형성",
  "미래역량강화": "교육", "교육비지원": "교육", "온라인교육": "교육",
  "건강": "복지 및 건강", "예술인지원": "문화 및 생활", "문화활동": "문화 및 생활",
  "문화활동 및 생활지원": "문화 및 생활", // 코드표에는 없고 실제 응답에서 확인
  "청년참여": "기타", "정책인프라구축": "기타", "청년국제교류": "기타", "권익보호": "기타",
};

/** 원문에 거주 외 지역 요건이 있을 수 있음을 알리는 표현. 검수 대상 표시에만 쓴다. */
const REGION_CAVEAT = /타\s*지역|전국|소재|재직|재학|근무|사업장|직장/;

const codes = (v: unknown) => (text(v)?.split(",").map((c) => c.trim()).filter(Boolean) ?? []);

function codeCondition(
  kind: Condition["kind"], raw: unknown, names: Record<string, string>, noLimit: string,
): Condition {
  const list = codes(raw);
  const base = { kind, structuredBy: "source" as const, originalText: list.join(",") || null };
  if (list.length === 1 && list[0] === noLimit) return { ...base, constraintState: "none" };
  if (list.length === 0) return { ...base, constraintState: "unknown" };
  // "기타"나 모르는 코드가 섞이면 허용 목록이 완전하지 않으므로 비교하지 않는다.
  if (!list.every((c) => c in names)) return { ...base, constraintState: "text_only" };
  return { ...base, constraintState: "specified", value: { allowed: list.map((c) => names[c]) } };
}

// 온통청년의 연령 필드·플래그와 zipCd는 뜻이 공식 확인되지 않았다 (D-33).
// 값은 참고 신호로만 보관하고, 충족·미충족의 근거가 되지 않게 항상 unknown으로 둔다.
function ageCondition(r: PolicyRecord, flags: string[]): Condition {
  const min = Number(text(r.sprtTrgtMinAge) ?? 0);
  const max = Number(text(r.sprtTrgtMaxAge) ?? 0);
  const flag = text(r.sprtTrgtAgeLmtYn);
  const base: Condition = {
    kind: "age", constraintState: "unknown", structuredBy: "source",
    originalText: `min=${min} max=${max} flag=${flag ?? ""}`,
  };
  // 0/0은 "제한 없음"인지 "미입력"인지 알 수 없다.
  if (min === 0 && max === 0) return base;
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max > 120 || (max !== 0 && min > max)) {
    flags.push("AGE_INVALID");
    return base;
  }
  flags.push("AGE_UNCONFIRMED");
  return { ...base, assumed: true, value: { min: min || null, max: max || null, flag } };
}

function residenceCondition(r: PolicyRecord, flags: string[]): Condition {
  const list = codes(r.zipCd);
  const valid = list.filter((c) => /^\d{5}$/.test(c));
  const base: Condition = {
    kind: "residence", constraintState: "unknown", structuredBy: "source", originalText: list.join(",") || null,
  };
  if (valid.length !== list.length) flags.push("REGION_CODE_INVALID");
  if (valid.length === 0) return base;
  const free = `${text(r.addAplyQlfcCndCn) ?? ""} ${text(r.ptcpPrpTrgtCn) ?? ""}`;
  if (REGION_CAVEAT.test(free)) flags.push("REGION_REVIEW");
  // regionSignal은 관련성 평가와 검수 대상 선정에만 쓴다 (matching-spec 4.6).
  return { ...base, assumed: true, value: { regionSignal: valid, complete: valid.length === list.length } };
}

function incomeCondition(r: PolicyRecord): Condition {
  const code = text(r.earnCndSeCd);
  const etc = text(r.earnEtcCn);
  const base = { kind: "income" as const, structuredBy: "source" as const, originalText: etc ?? code };
  if (code === "0043001" && !etc) return { ...base, constraintState: "none" };
  // 연소득(002)의 금액 단위가 확인되지 않아 숫자 비교를 하지 않는다.
  if (code || etc) return { ...base, constraintState: "text_only" };
  return { ...base, constraintState: "unknown" };
}

function textCondition(kind: "other" | "exclusion", raw: unknown): Condition {
  const t = text(raw);
  const base = { kind, structuredBy: "source" as const, originalText: t };
  if (!t) return { ...base, constraintState: "unknown" };
  if (isNoRestrictionText(t)) return { ...base, constraintState: "none" };
  return { ...base, constraintState: "text_only" };
}

function applyPeriod(r: PolicyRecord, flags: string[]): ApplyPeriod {
  const raw = text(r.aplyYmd);
  const none = { start: null, end: null, text: raw };
  const code = text(r.aplyPrdSeCd);
  if (code === "0057002") return { type: "always", ...none };
  if (code === "0057003") return { type: "closed", ...none };
  if (code === "0057001" && raw) {
    const parts = raw.split("~").map((p) => parseYmd(p));
    if (parts.length === 2 && parts[0] && parts[1] && parts[0] <= parts[1]) {
      return { type: "fixed", start: parts[0], end: parts[1], text: raw };
    }
    flags.push("PERIOD_INVALID");
  }
  return { type: "unknown", ...none };
}

export function mapPolicy(r: PolicyRecord): NormalizedPolicy {
  const flags: string[] = [];
  const externalId = text(r.plcyNo);
  const title = text(r.plcyNm);
  const sourceUrl = safeUrl(r.refUrlAddr1) ?? safeUrl(r.refUrlAddr2);
  const mid = text(r.mclsfNm)?.split(",")[0]?.trim() ?? "";
  const category = CATEGORY[mid];
  if (!category) flags.push("CATEGORY_UNMAPPED");
  if (!externalId || !title) flags.push("REQUIRED_MISSING");
  if (!sourceUrl) flags.push("SOURCE_URL_MISSING");
  if (text(r.aplyUrlAddr) && !safeUrl(r.aplyUrlAddr)) flags.push("APPLY_URL_INVALID");
  const approved = text(r.plcyAprvSttsCd) === "0044002";
  if (!approved) flags.push("NOT_APPROVED");

  const special = codeCondition("other", r.sbizCd ?? r.sBizCd, SPECIAL, "0014010");
  if (codes(r.sbizCd ?? r.sBizCd).some((c) => SENSITIVE_SPECIAL.includes(c))) special.sensitive = true;

  const period = applyPeriod(r, flags);
  const operatorName = text(r.operInstCdNm);
  const updated = text(r.lastMdfcnDt);

  return {
    sourceId: "S01",
    externalId: externalId ?? "",
    title: title ?? "",
    summary: text(r.plcyExplnCn),
    benefitText: text(r.plcySprtCn),
    categoryPrimary: category ?? "기타",
    applyPeriod: period,
    applyMethod: text(r.plcyAplyMthdCn),
    documents: text(r.sbmsnDcmntCn),
    operatorName,
    supervisorName: text(r.sprvsnInstCdNm),
    contact: null, // API에 문의처 필드가 없다.
    sourceUrl,
    applyUrl: safeUrl(r.aplyUrlAddr),
    sourceUpdatedAt: updated && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(updated)
      ? `${updated.replace(" ", "T")}+09:00` : null,
    conditions: [
      ageCondition(r, flags),
      residenceCondition(r, flags),
      incomeCondition(r),
      codeCondition("household", r.mrgSttsCd, { "0055001": "기혼", "0055002": "미혼" }, "0055003"),
      codeCondition("employment", r.jobCd, JOB, "0013010"),
      codeCondition("education", r.schoolCd, SCHOOL, "0049010"),
      codeCondition("education", r.plcyMajorCd, {
        "0011001": "인문", "0011002": "사회", "0011003": "상경", "0011004": "이학",
        "0011005": "공학", "0011006": "예체능", "0011007": "농산업",
      }, "0011009"),
      special,
      textCondition("other", r.addAplyQlfcCndCn),
      textCondition("exclusion", r.ptcpPrpTrgtCn),
    ],
    completeness: "partial",
    publishState: externalId && title && sourceUrl && approved ? "published" : "held",
    flags,
    dedupKey: dedupKey([title, operatorName, text(r.zipCd), period.start?.slice(0, 4)]),
  };
}
