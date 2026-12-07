// 외부 AI로 보내기 전의 최소화: 민감 문장 제외 → 식별 정보 가림 (ai-counseling-spec 3.1).
// 규칙 탐지는 완전하지 않으며 이름·회사·학교 이름은 찾지 못한다. 그래서 보내는 항목 자체를 줄인다.
import type { SensitiveKey } from "../../domain/model/common.ts";

const IDENTIFIERS: [kind: string, label: string, pattern: RegExp][] = [
  ["email", "[이메일]", /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g],
  ["url", "[링크]", /\bhttps?:\/\/\S+|\bwww\.\S+/g],
  ["messenger", "[아이디]", /(카카오톡|카톡|인스타그램|인스타|텔레그램|아이디|ID)\s*(아이디|ID)?\s*[:은는]?\s*@?[A-Za-z][A-Za-z0-9._]{2,}/gi],
  ["resident_id", "[등록번호]", /(?<!\d)\d{6}\s?-?\s?[0-8]\d{6}(?!\d)/g],
  ["card", "[카드번호]", /(?<!\d)\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}(?!\d)/g],
  ["license", "[면허번호]", /(?<!\d)\d{2}-\d{2}-\d{6}-\d{2}(?!\d)/g],
  ["phone", "[전화번호]", /(?<!\d)(01[016789]|0[2-6]\d?|070)[ .-]?\d{3,4}[ .-]?\d{4}(?!\d)/g],
  ["passport", "[여권번호]", /(?<![A-Za-z0-9])[MSRODG]\d{8}(?!\d)/g],
  ["account", "[계좌번호]", /(?<!\d)\d{2,6}-\d{2,6}-\d{2,8}(?!\d)/g],
  ["address", "[상세주소]", /[가-힣0-9]{1,10}(로|길)\s?\d+(-\d+)?(번길\s?\d+)?(?![가-힣\d])|\d{1,4}동\s?\d{1,4}호|\d{1,5}(-\d+)?\s?번지/g],
  ["long_number", "[번호]", /(?<!\d)\d{7,}(?!\d)/g],
];

export function maskIdentifiers(text: string): { text: string; kinds: string[] } {
  const kinds: string[] = [];
  let out = text;
  for (const [kind, label, pattern] of IDENTIFIERS) {
    out = out.replace(pattern, () => {
      if (!kinds.includes(kind)) kinds.push(kind);
      return label;
    });
  }
  return { text: out, kinds };
}

export const hasIdentifiers = (text: string): boolean => maskIdentifiers(text).kinds.length > 0;

type SensitiveKind = SensitiveKey | "other";
const SENSITIVE: [SensitiveKind, RegExp][] = [
  ["disability", /장애(?!물)|지체|청각|시각\s?장애|발달\s?지연/],
  ["health", /병원|질환|질병|진단|수술|치료|투병|복용|정신과|우울|공황|불안\s?장애|임신|자해|자살|죽고/],
  ["basic_livelihood", /수급|차상위|기초\s?생활/],
  ["single_parent", /한부모|미혼모|미혼부/],
  ["other", /종교|교회|성당|절에 다|동성애|성\s?정체성|전과|범죄\s?경력|노조|정당/],
];

/** 민감한 표현이 든 문장을 통째로 뺀다. 무엇을 뺐는지는 종류만 알린다. */
export function removeSensitive(text: string): { text: string; kinds: SensitiveKind[] } {
  const kinds = new Set<SensitiveKind>();
  const kept = text.split(/(?<=[.!?\n])/).filter((sentence) => {
    const hit = SENSITIVE.filter(([, pattern]) => pattern.test(sentence));
    hit.forEach(([kind]) => kinds.add(kind));
    return hit.length === 0;
  });
  return { text: kept.join("").trim(), kinds: [...kinds] };
}

export type Prepared =
  | { ok: true; text: string; maskedKinds: string[]; removedKinds: SensitiveKind[] }
  /** failed: 검사 실패 / empty: 보낼 내용이 없음. 어느 경우에도 전송하지 않는다. */
  | { ok: false; reason: "failed" | "empty" };

export function prepareForAi(text: string, steps = { removeSensitive, maskIdentifiers }): Prepared {
  try {
    const safe = steps.removeSensitive(text);
    const masked = steps.maskIdentifiers(safe.text);
    // 가린 뒤에도 남았으면 검사가 잘못된 것이므로 보내지 않는다.
    if (hasIdentifiers(masked.text)) return { ok: false, reason: "failed" };
    if (!masked.text.replace(/\[[^\]]+\]/g, "").trim()) return { ok: false, reason: "empty" };
    return { ok: true, text: masked.text, maskedKinds: masked.kinds, removedKinds: safe.kinds };
  } catch {
    return { ok: false, reason: "failed" };
  }
}
