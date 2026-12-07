// 가상 분석기. 몇 가지 문장 규칙으로 흉내 낼 뿐이며 실제 LLM의 이해·추론 능력을 재현하지 않는다.
// 외부로 아무것도 보내지 않는다.
import type { AnalyzeRequest, LlmProvider } from "./provider.ts";

type Fact = { field: string; value: unknown; quote: string; needsConfirmation?: boolean };
type Hit = { value: unknown; quote: string };

const OTHER_PERSON = /^(\s*)(제\s?)?(친구|동생|부모님|엄마|아빠|언니|오빠|누나|형|가족|애인)(가|이|는|은|도)/;
const PAST = /예전|옛날|작년|과거/;

function first(sentences: string[], pattern: RegExp): { match: RegExpExecArray; sentence: string } | null {
  for (const sentence of sentences) {
    const match = pattern.exec(sentence);
    if (match) return { match, sentence };
  }
  return null;
}

function extract({ userText, allowed }: AnalyzeRequest) {
  // 다른 사람 이야기와 지난 일은 본인의 현재 상태로 쓰지 않는다.
  const all = userText.split(/(?<=[.!?\n])/).map((s) => s.trim()).filter(Boolean);
  const mine = all.filter((s) => !OTHER_PERSON.test(s) && !PAST.test(s));
  const facts: Fact[] = [];
  const conflicts: { field: string; options: Hit[] }[] = [];
  const add = (field: string, value: unknown, found: ReturnType<typeof first>, needsConfirmation = false) => {
    if (found) facts.push({ field, value, quote: found.match[0], needsConfirmation });
  };

  const age = first(mine, /(만\s*)?(\d{2})\s*(살|세)(?!대)/);
  if (age) add("age", Number(age.match[2]), age, !age.match[1]);

  const stems = allowed.regions.map((r) => ({ ...r, stem: r.name.replace(/(통합특별시|특별자치시|특별시|광역시|시|군|구|도)$/, "") }));
  const hits = stems.filter((r) => r.stem.length >= 2 && mine.some((s) => s.includes(r.stem)));
  // 상위 지역과 하위 지역이 함께 나오면 하위 지역을 쓴다.
  const leaves = hits.filter((r) => !hits.some((o) => o.parent === r.code));
  const quoteOf = (stem: string) => ({ value: "", quote: stem });
  if (leaves.length === 1) facts.push({ field: "residenceRegion", value: leaves[0]!.code, quote: leaves[0]!.stem });
  if (leaves.length > 1) {
    conflicts.push({ field: "residenceRegion", options: leaves.map((r) => ({ ...quoteOf(r.stem), value: r.code })) });
  }

  const working = first(mine, /(회사|직장)(에)?\s?다(니|녀)|재직|일하고\s?있|알바\s?(를)?\s?(하|해|중|줄)|아르바이트(를)?\s?(하|해)|프리랜서/);
  const notWorking = first(mine, /일을?\s?(쉬|안\s?하)|일은?\s?안\s?하|백수|무직|미취업|취업\s?준비|구직\s?중|취준|퇴사했|그만뒀/);
  if (working && notWorking) {
    conflicts.push({
      field: "employmentStatus",
      options: [{ value: "working", quote: working.match[0] }, { value: "not_working", quote: notWorking.match[0] }],
    });
  } else {
    add("employmentStatus", "working", working);
    add("employmentStatus", "not_working", notWorking);
  }
  add("workTypes", ["part_time"], first(mine, /알바|아르바이트/));
  add("workTypes", ["freelancer"], first(mine, /프리랜서/));
  add("jobSeeking", true, first(mine, /취업\s?준비|구직|취준|일자리를?\s?(찾|구)/));
  add("startupPreparing", true, first(mine, /창업\s?(을)?\s?(준비|하고\s?싶)/));

  const university = first(mine, /대학생|대학(교)?(에)?\s?(다니|재학)/);
  add("enrollmentStatus", "enrolled", university);
  add("enrollmentLevel", "university", university);
  add("enrollmentStatus", "on_leave", first(mine, /휴학/));
  add("highestEducation", "bachelor", first(mine, /대학(교)?(은|는|을)?\s?졸업했|대졸/));
  add("housingType", "monthly_rent", first(mine, /월세(로)?\s?(살|거주)|월세방/));
  add("housingType", "family_home", first(mine, /부모님(\s?집|이랑 살|과 살)/));

  const income = first(mine, /(월|한\s?달에?)\s*(\d{2,4})\s*(만\s?원)?\s*(정도)?\s*(벌|받)/);
  if (income) {
    const won = Number(income.match[2]) * 10_000;
    // 세전인지 알 수 없으므로 사용자가 확인해야 쓴다.
    add("personalIncome", { min: won, max: won + 1, period: "monthly" }, income, true);
  }

  const wish = (pattern: RegExp) => mine.some((s) => pattern.test(s) && /싶|준비|찾|원해|필요/.test(s));
  const mentioned = (pattern: RegExp) => first(mine, pattern);
  const topics = [
    { category: "jobs", pattern: /취업|이직|일자리|구직/, goal: "get_job" },
    { category: "housing", pattern: /독립|이사|월세|보증금|전세|집\s?구/, goal: "move_out" },
    { category: "finance", pattern: /돈|생활비|대출|빚|저축|학자금/, goal: "save_money" },
    { category: "startup", pattern: /창업/, goal: "start_business" },
    { category: "education", pattern: /배우|교육|자격증|공부/, goal: "build_skills" },
  ];
  const interests = topics.filter((t) => wish(t.pattern)).map((t) => t.category);
  const goals = topics
    .filter((t) => wish(t.pattern) && (t.category !== "housing" || wish(/독립|이사/)) && (t.category !== "finance" || wish(/저축|모으/)))
    .map((t) => t.goal);
  const inferredNeeds = topics.flatMap((t) => {
    const found = mentioned(t.pattern);
    return found ? [{ category: t.category, quote: found.match[0] }] : [];
  });
  const concerns = [
    mentioned(/월세|보증금/) && "주거비",
    mentioned(/생활비|돈|빚/) && "생활비",
  ].filter((c): c is string => !!c);

  return {
    facts, conflicts, interests, goals, inferredNeeds, concerns,
    plannedChanges: [first(mine, /퇴사(할|해|하려|예정)/) && "resign", first(mine, /졸업\s?(예정|해|하려)/) && "graduate"].filter(Boolean),
  };
}

export const mockProvider: LlmProvider = {
  name: "mock",
  external: false,
  analyze: async (request) => JSON.stringify(extract(request)),
  summarize: async (request) => ({
    summary: "알려 주신 상황과 관련 있는 정책을 모았어요. 신청 조건은 정책마다 확인해 주세요.",
    mentionedPolicyIds: request.policies.map((p) => p.id),
  }),
};
