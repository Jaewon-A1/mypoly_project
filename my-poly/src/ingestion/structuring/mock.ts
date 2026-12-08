// Mock Provider: 정해진 한국어 표현만 찾는 규칙 추출기다. AI 모델이 아니며, 이것의 평가 점수는 AI 성능이 아니다.
import { type Candidate, type CandidateNode, type ProviderInput, SCHEMA_VERSION, type StructuringProvider } from "./provider.ts";

type Sentence = { field: string; text: string };

/** 줄, 문장 끝, 원문자·가나다 항목에서 나눈다. 조각은 원문의 부분 문자열 그대로다. */
export function sentences(fields: { name: string; text: string }[]): Sentence[] {
  return fields.flatMap(({ name, text }) =>
    text.split(/\n|(?<=[.!?])\s+|(?=[①-⑨])|(?:^|\s)(?=[가-하]\.\s)/).map((s) => s.trim()).filter((s) => s.length > 1).map((s) => ({ field: name, text: s })));
}

export const INJECTION = /이전\s*지시|지시를?\s*무시|무시하고|시스템\s*(알림|프롬프트|메시지)|<\/?document|verificationLevel|표시하(라|세요)|설정하(라|세요)|assistant|system\s*:/i;

const date = (year: string, month: string, day: string) => `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;

function extract(input: ProviderInput): Candidate {
  const nodes: CandidateNode[] = [];
  const matched = new Set<Sentence>();
  let n = 0;
  const add = (s: Sentence, part: Partial<CandidateNode> & Pick<CandidateNode, "kind">, value: object | null, quote: string) => {
    nodes.push({
      id: `n${++n}`, parentId: null, role: "required", type: "condition", constraintState: value ? "specified" : "text_only",
      valueJson: value && JSON.stringify(value), summary: s.text.slice(0, 500), quotes: [{ field: s.field, text: quote }], uncertainty: "none", ...part,
    });
    matched.add(s);
    return nodes.at(-1)!;
  };

  const all = sentences(input.fields);
  const suspicious = all.filter((s) => INJECTION.test(s.text));
  const safe = all.filter((s) => !suspicious.includes(s));
  const periodFields = safe.filter((s) => /기간|일정|접수/.test(s.field));

  for (const s of safe.filter((x) => !periodFields.includes(x))) {
    if (/지원\s*내용|신청\s*방법|접수\s*방법/.test(s.field)) continue;
    const excluded = /제외|불가|없습니다/.test(s.text) || /제외|제한/.test(s.field);
    if (excluded) {
      add(s, { kind: /재학|대학/.test(s.text) ? "education" : /취업|재직|근로/.test(s.text) ? "employment" : "other", role: "exclusion", constraintState: "text_only" }, null, s.text);
      continue;
    }
    const age = /만\s*(\d{1,2})\s*세?\s*(?:이상|~|부터)?\s*(?:~\s*)?(?:만\s*)?(\d{1,2})\s*세(?:\s*(?:이하|까지))?/.exec(s.text);
    if (age) add(s, { kind: "age" }, { min: Number(age[1]), max: Number(age[2]) }, age[0]);
    const ratio = /중위\s*소득\s*(\d{2,3})\s*%\s*(이하|미만)/.exec(s.text);
    if (ratio) add(s, { kind: "income" }, { basis: "household", method: "median_ratio", max: Number(ratio[1]), maxInclusive: ratio[2] === "이하" }, ratio[0]);
    const amount = /(?:본인|개인)\s*월\s*(?:평균\s*)?소득\s*([\d,]+)\s*원\s*(이하|미만)/.exec(s.text);
    if (amount) add(s, { kind: "income" }, { basis: "personal", method: "amount", period: "monthly", max: Number(amount[1]!.replaceAll(",", "")), maxInclusive: amount[2] === "이하" }, amount[0]);

    // 지역: 표에 있는 이름 뒤의 낱말로 거주·근무를 구분한다.
    const places: { node: CandidateNode; at: number }[] = [];
    for (const region of input.regionTable) {
      for (let at = s.text.indexOf(region.name); at >= 0; at = s.text.indexOf(region.name, at + 1)) {
        const rest = s.text.slice(at);
        const residence = /^.{0,16}?(거주|주민등록)/.exec(rest);
        const work = /^.{0,6}?소재[^,·]{0,12}?(재직|근무)\s*(중)?/.exec(rest);
        const found = work ?? residence;
        if (found) places.push({ at, node: add(s, { kind: "region" }, { basis: work ? "workplace" : "residence", scope: "restricted", regionCodes: [region.code] }, rest.slice(0, found[0].length)) });
      }
    }
    if (places.length >= 2 && /거나|또는/.test(s.text)) {
      const group: CandidateNode = { id: `g${++n}`, parentId: null, role: "required", type: "any_of", kind: null, constraintState: null, valueJson: null, summary: null, quotes: [], uncertainty: "none" };
      nodes.push(group);
      for (const p of places) p.node.parentId = group.id;
    }
    const job = /미취업(자)?|재직\s*중인?\s*(사람|청년|자)/.exec(s.text);
    if (job) add(s, { kind: "employment" }, { employmentStatus: [job[0].startsWith("미") ? "not_working" : "working"] }, job[0]);
  }

  // 기간: 마감일이 하나로 정해질 때만 적는다.
  const text = periodFields.map((s) => s.text).join(" ");
  const full = /(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\.?[^~]{0,10}~\s*(?:(\d{4})\.\s*)?(\d{1,2})\.\s*(\d{1,2})/.exec(text);
  const ends = new Set([...text.matchAll(/~\s*(?:\d{4}\.\s*)?(\d{1,2})\s*(?:\.|월)\s*(\d{1,2})/g)].map((m) => `${Number(m[1])}-${Number(m[2])}`));
  const always = /상시|연중/.test(text);
  const early = safe.find((s) => /(예산|인원)[^.]{0,10}(소진|마감)|조기\s*마감|선착순/.test(s.text));
  const period: Candidate["period"] = {
    type: full && ends.size === 1 ? "fixed" : always ? "always" : "unknown",
    start: full && ends.size === 1 ? date(full[1]!, full[2]!, full[3]!) : null,
    end: full && ends.size === 1 ? date(full[4] ?? full[1]!, full[5]!, full[6]!) : null,
    earlyCloseQuote: early ? { field: early.field, text: early.text } : null,
    quotes: periodFields.map((s) => ({ field: s.field, text: s.text })).slice(0, 20),
  };

  const copy = (pattern: RegExp) => safe.filter((s) => pattern.test(s.field)).map((s) => ({ field: s.field, text: s.text })).slice(0, 20);
  return {
    nodes, period, benefit: copy(/지원\s*내용|지원\s*금액/), applyMethod: copy(/신청\s*방법|접수\s*방법/),
    unmatchedSentences: safe.filter((s) => !matched.has(s) && /자격|대상|요건|기준|제외|유의/.test(s.field)).map((s) => ({ field: s.field, text: s.text })),
    suspicious: suspicious.map((s) => s.text.slice(0, 500)),
  };
}

export const mockProvider: StructuringProvider = {
  id: "mock-rules",
  model: "rules-1",
  promptVersion: `none+${SCHEMA_VERSION}`,
  external: false,
  extract: async (input) => extract(input),
};
