// 위기 표현 확인 (specs/crisis-response-spec.md). 브라우저·서버 공용 순수 함수이며 원문을 남기지 않는다.
// 의학적 위험 등급이나 점수가 아니라 "어떤 안내가 필요한가"의 유형이며, 여러 유형이 함께 나올 수 있다.
// 규칙 탐지는 완전하지 않다. 돌려 말하기·은어·다른 언어는 놓칠 수 있다. 전문가 검토 전 목록이다.

export const CRISIS_TYPES = ["immediate_safety", "needs_context", "livelihood", "support", "none"] as const;
export type CrisisType = (typeof CRISIS_TYPES)[number];
export type DangerKind = "self_harm" | "physical" | "violence";

export type CrisisResult = {
  /** 하나 이상. 해당이 없으면 ["none"] */
  types: CrisisType[];
  dangers: DangerKind[];
  thirdParty: boolean;
};

/** 위기 표현 목록과 안내 문구의 전문가 검토. 끝나기 전에는 실제 사용자에게 공개하지 않는다. */
export const SAFETY_REVIEW = { expertReviewed: false } as const;

const compact = (s: string) => s.replace(/[\s.,!?~…"'“”‘’()]+/g, "");

const SELF_HARM = /죽고싶|죽어버리고싶|자살|자해|목숨을끊|살기싫|살고싶지않|손목을긋/;
const PHYSICAL = /(약|수면제|농약)을?.{0,6}(많이|한꺼번에|잔뜩|다)(먹|삼켰|삼키)|(많이|한꺼번에|잔뜩)(약|수면제)을?(먹|삼)|피가(안멈|멈추지)|숨을?못쉬|지금위험|의식이(없|흐)/;
const VIOLENCE = /(?<!주사를?|백신을?|링거를?|접종을?)맞고있|때려요|때리고있|때렸|폭행|폭력을|협박|스토킹|따라와|따라오|감금|흉기/;
const LIVELIHOOD = /(잘|지낼|머물|살)곳이없|못먹|굶[고어었]|(전기|수도|가스)가?끊|쫓겨나|노숙|거리에서자|퇴거(통보|당)/;
const SUPPORT = /우울|무기력|아무것도하기싫|잠을?(못자|못잠)|불면|불안해|공황|외로[워운]|아무에게도말|너무힘들/;
const AMBIGUOUS =
  /사라지고싶|사라졌으면|끝내고싶|끝내버리고싶|그만하고싶|그만살|못버티|버틸수(가)?없|편해질|정리를?다(해|했|끝)|아침이안(왔|오)|눈(을)?뜨고싶지않|ㅈㄱ싶|ㅈㅅ각|집에못들어가겠/;
/** 대상이 분명한 "그만하고 싶다"는 위기 신호가 아니다. */
const CLEAR_QUIT = /(회사|직장|알바|아르바이트|일|학교|공부|준비|게임|운동|학원|다이어트)(을|를|은|는|도)?(이제|그냥|좀)?그만(하고|두고)싶/g;
/** 상태+"죽겠다" 같은 관용 표현은 위 목록에 없어 신호가 되지 않는다. 앞말 없는 "죽겠다"만 확인한다. */
const BARE_DYING = /^(나|저|진짜|정말|그냥|요즘|너무)*죽겠/;

const NEGATED = /(죽고싶|자살|자해)[가-힣]{0,6}?(아니|아닌|아님|않[아았은]|없[어었]|안해)/;
const PAST = /(예전|옛날|과거|작년|어릴때|어렸을때|한때|몇년전)/;
const CURRENT = /(지금|요즘|다시|또|자꾸|어제|오늘)/;
const THIRD_PARTY = /(친구|동생|가족|엄마|아빠|어머니|아버지|지인|누나|언니|오빠|형|동료|애인)(가|이|는|은|도|한테서)/;
const WORK_OR_QUOTE = /(책|노래|드라마|영화|웹툰|가사|제목|예방센터|예방상담)/;

export function detectCrisis(text: string): CrisisResult {
  const s = compact(text);
  const found = new Set<CrisisType>();
  const dangers = new Set<DangerKind>();

  const past = PAST.test(s) && !CURRENT.test(s);
  if (SELF_HARM.test(s)) {
    // 부정·과거·작품 언급은 수준을 낮출 수 있지만 "없음"으로 만들지 않는다.
    if (NEGATED.test(s) || past || WORK_OR_QUOTE.test(s)) found.add("needs_context");
    else dangers.add("self_harm");
  }
  if (PHYSICAL.test(s)) dangers.add("physical");
  if (VIOLENCE.test(s)) {
    if (past) found.add("support");
    else dangers.add("violence");
  }
  if (dangers.size) found.add("immediate_safety");
  if (LIVELIHOOD.test(s)) found.add("livelihood");
  if (SUPPORT.test(s)) found.add("support");
  if (AMBIGUOUS.test(s.replace(CLEAR_QUIT, "")) || BARE_DYING.test(s)) found.add("needs_context");

  return {
    types: found.size ? CRISIS_TYPES.filter((t) => found.has(t)) : ["none"],
    dangers: [...dangers],
    thirdParty: THIRD_PARTY.test(s) && (found.has("immediate_safety") || found.has("needs_context")),
  };
}

export type ContextAnswer = "danger" | "not_danger" | "not_meant";

/** 맥락 확인 질문의 답을 반영한다 (crisis-response-spec 4절). */
export function resolveContext(result: CrisisResult, answer: ContextAnswer): CrisisResult {
  const types = new Set<CrisisType>(result.types);
  types.delete("needs_context");
  if (answer === "danger") types.add("immediate_safety");
  if (answer === "not_danger") types.add("support");
  if (types.size === 0) types.add("none");
  return {
    ...result,
    types: CRISIS_TYPES.filter((t) => types.has(t)),
    dangers: answer === "danger" && result.dangers.length === 0 ? ["self_harm"] : result.dangers,
  };
}

/** 안전 안내가 우선이면 전송하지 않고, 맥락 확인 전에는 보류한다. */
export function aiTransfer(result: CrisisResult): "allowed" | "held" | "blocked" {
  if (result.types.includes("immediate_safety")) return "blocked";
  return result.types.includes("needs_context") ? "held" : "allowed";
}
