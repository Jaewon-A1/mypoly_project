// 위기 표현 확인 (specs/crisis-response-spec.md). 브라우저·서버 공용 순수 함수이며 원문을 남기지 않는다.
// 의학적 위험 등급이나 점수가 아니라 "어떤 안내가 필요한가"의 유형이며, 여러 유형이 함께 나올 수 있다.
// 규칙 탐지는 완전하지 않으며 많이 놓친다 (KI-34). 전문가 검토 전의 임시 규칙이다. 진단이나 위기 상담이 아니다.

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

// 1) 정규화: 흔한 오탈자·신조어를 맞추고 공백과 부호를 지운다. 원문은 바꾸지 않는다.
// 초성 줄임말은 다른 뜻("ㅈㅅ"=죄송)일 수 있어 바꾸지 않고 확인 대상으로만 본다.
const VARIANTS: [RegExp, string][] = [
  [/[ㅠㅜㅋㅎ]+/g, ""],
  [/(.)\1{2,}/g, "$1"],
  [/시퍼|시포|시픔|싶당|싶엉|싶듬|십다|십어/g, "싶어"],
  [/뒤지고|뒈지고|디지고|죽구/g, "죽고"],
  [/주것으면|죽엇으면|뒤졌으면/g, "죽었으면"],
  [/죽고십|죽고 ?싶/g, "죽고싶"],
];

function normalize(sentence: string): string {
  const compacted = sentence.replace(/[\s.,!?~…·"'“”‘’()]+/g, "");
  return VARIANTS.reduce((t, [pattern, to]) => t.replace(pattern, to), compacted);
}

// 2) 다른 뜻으로 쓰인 말은 먼저 지운다.
const UNRELATED =
  /자살골|자살점|(주사|백신|접종|링거|예방접종)(을|를)?맞|(비|눈|바람)(을|를)?맞|(한방|퇴짜|바람|도둑|야단|꾸중|폭탄|벼락|면박)을?맞|(문제|답|점수)를?다?맞/g;
/** 직업·교육 이야기에 나오는 위기 낱말 */
const AS_TOPIC = /(자살|자해|폭력|학대)(예방|상담)?(교육|강사|상담사|상담원|센터)(에서)?(일|취업|근무|되고|하고싶|자격|봉사|를?준비)[가-힣]*|(자살|폭력|학교폭력|가정폭력)예방(교육)?(강사|지도사|활동)[가-힣]*/g;

// 3) 신호
const DEATH_WISH =
  /죽고만?싶|죽어버리|죽었으면(좋|하|싶)|죽는게(더)?(낫|나|편)|죽는편이|죽어야(겠|지|할|될)|죽을까(봐|싶|해|생각)|죽으려|죽을(생각|결심|마음)|자살|자해|목숨을?(끊|버리)|생을(마감|끝)|살기(가)?싫|살고싶지(가|도)?않|극단적(인)?(선택|생각)|세상을?(뜨|떠나)고싶/;
const SELF_INJURY =
  /(손목|팔목|팔|허벅지|제몸|내몸)(에|을|를)?[가-힣]{0,6}?(긋|그었|그어|상처를?(냈|내)|베었|베고|그음)|(스스로|나자신|내자신|저자신)(를|을)?[가-힣]{0,4}?(해치|다치게|상처)|해치고싶(?!지않)/;
const PHYSICAL =
  /(약|수면제|진통제|알약)을?[가-힣0-9]{0,8}?(많이|한꺼번에|잔뜩|전부|왕창|몰아서?|한통|수십알|다)(먹|삼)|(많이|한꺼번에|왕창|몰아서)(약|수면제)을?(먹|삼)|피가?(안멈|멈추지)|피를?(너무|많이)흘|숨(을|이)?(못|안)(쉬|쉼)|의식(이|을)?(없|잃|흐려)|쓰러졌|지금위험|응급(상황|실에)/;
const VIOLENCE =
  /(한테|에게|에게서)[가-힣]{0,8}?맞(고|아|았|는)|맞고(있|살|지내)|때려|때리|때렸|때릴|(을|를|저|나)(패고|패요|팼)|밀치|밀쳤|목을?(졸|조르|조름)|발로(차|찼)|걷어차|머리채|뺨을|멍(이)?(들|투성)|폭행|폭력|학대|협박|죽이겠다|죽인다(고|며|네|는데)|죽여버린다|칼(을)?(들|꺼내|휘)|흉기|스토킹|따라(와|오|다녀)|미행|감금|가둬|가두|못나가게|성폭|성추행|강간|강제로[가-힣]{0,6}?(만|키스|하)|(영상|사진)을?[가-힣]{0,4}?(유포|뿌리)겠|물건을?(던|부수|부쉈)/;
const LIVELIHOOD =
  /(쌀|먹을(것|게|거)|식량|끼니|반찬)(이|도|가)?[가-힣]{0,6}?(없|떨어|못)|밥(을|도)?(못먹|굶)|굶(고|었|어|는|음|주)|며칠[가-힣]{0,6}?(못|안)먹|(잘|지낼|머물|살|갈)(곳|데)(이|가|도)?(없|마땅)|길(바닥)?(에|에서)?(나앉|자야|자고|지내)|거리에(서)?(나앉|자야|자고|지내)|노숙|쫓겨(나|남|났)|퇴거(통보|당|하라|해야)|방(을)?빼(라|야|달)|(전기|수도|가스|난방)(가|이|를)?끊|(찜질방|PC방|피시방|차)에서(자고|자는|지내|잠)/;
const SUPPORT =
  /우울|무기력|의욕(이)?(없|안)|아무것도(하기싫|못하겠)|눈물(이|만)?(계속|자꾸|멈|나)|(계속|자꾸|매일|밤마다)(눈물|울)|펑펑울|잠(을|이)?(못|안)(자|와|옴|들)|불면|불안(해|하|감|증)|공황|외로[워운움]|혼자인(것|거)|말할사람(이|도)?없|내편(이)?(하나도)?없|가슴(이)?답답|숨막(혀|힐)|무가치|쓸모(가)?없는(사람|인간|것)|내가(너무)?싫|너무힘들/;
const AMBIGUOUS =
  /사라지고싶|사라지면|사라졌으면|없어지고싶|없어졌으면|(제|내)가없(어도|으면|는게|어야)|(없어도|없는게)(될|되|낫|나을|괜찮)|(영원히|그냥|계속)(잠들|자)(고싶|었으면)|잠들었으면|깨지않(았으면|고)|안깼으면|안일어났으면|눈(을)?뜨고싶지않|눈뜨기(가)?싫|아침이안(왔|오)|살아야(할|하는)?이유|살(아갈)?이유(를|가)?(모르|없)|왜(사는지|살아야)|살아서뭐|살(아갈)?(가치|의미)|삶(의|이)?(의미|끝)|다끝(내|났으면)|끝내고싶|끝내버리|끝났으면|그만하고싶|그만살|못버티|못견디|버틸(수|힘)(가|이)?없|한계(야|예요|에요|인것)|다포기|편해질|편해지고싶|(주변|신변|물건|짐)(을|를|은)?[가-힣]{0,3}?정리(를)?(다|해|했)|마지막(인사|이될)|유서|죽이고싶|죽여버리고싶|집에못들어가겠|ㅈㅅ(각|하고싶|마렵)|ㅈㄱ싶|ㅈㅎ(했|하고)/;
/** 대상이 분명한 "그만/끝내고 싶다"는 위기 신호가 아니다. */
const CLEAR_QUIT =
  /(회사|직장|알바|아르바이트|일|학교|공부|준비|게임|운동|학원|다이어트|과제|업무|시험|프로젝트)(을|를|은|는|도)?(이제|그냥|좀|빨리|다)*(그만(하고|두고)|끝내고)싶/g;
/** 상태+"죽겠다"는 관용 표현으로 본다. 앞말 없는 "죽겠다·죽을 것 같다"만 확인한다. */
const BARE_DYING = /^(나|저|난|진짜|정말|그냥|요즘|너무|아)*(죽겠|죽을것같)/;

// 4) 문장 안의 맥락
const NEGATED = /(죽고싶|자살|자해)[가-힣]{0,8}?(아니|아닌|아님|않[아았은]|없[어었]|안해|안함)/;
const VIOLENCE_NEGATED = /(때리|폭행|협박)지(는)?(않|안)/;
const PAST = /예전|옛날|과거|작년|재작년|어릴때|어렸을때|한때|몇년전|(중|고등)학교때|학창시절/;
const CURRENT = /지금|요즘|다시|또|자꾸|어제|오늘|아직|여전|계속|방금|최근/;
const THIRD_PARTY = /(친구|동생|가족|엄마|아빠|어머니|아버지|지인|누나|언니|오빠|형|동료|애인|룸메|선배|후배)(가|이|는|은|도|한테서)/;
const FICTION = /책|노래|드라마|영화|웹툰|소설|가사|제목|게임|대사/;
const HOTLINE = /(자살|폭력)(예방)?(상담)?(전화|번호|센터)/;

export function detectCrisis(text: string): CrisisResult {
  const found = new Set<CrisisType>();
  const dangers = new Set<DangerKind>();
  let thirdParty = false;

  for (const sentence of text.split(/[.!?\n~]+/)) {
    const s = normalize(sentence).replace(UNRELATED, "").replace(AS_TOPIC, "");
    if (!s) continue;
    const past = PAST.test(s) && !CURRENT.test(s);
    const fiction = FICTION.test(s);
    // 위험 신호라도 부정·지난 일·작품 이야기면 단정하지 않고 묻는다.
    const danger = (kind: DangerKind) => {
      dangers.add(kind);
      found.add("immediate_safety");
    };
    if (DEATH_WISH.test(s) || SELF_INJURY.test(s)) {
      if (NEGATED.test(s) || past || fiction || HOTLINE.test(s)) found.add("needs_context");
      else {
        danger("self_harm");
        thirdParty ||= THIRD_PARTY.test(s);
      }
    }
    if (PHYSICAL.test(s)) {
      if (past || fiction) found.add("needs_context");
      else danger("physical");
    }
    if (VIOLENCE.test(s)) {
      if (past) found.add("support");
      else if (fiction || VIOLENCE_NEGATED.test(s) || HOTLINE.test(s)) found.add("needs_context");
      else danger("violence");
    }
    if (LIVELIHOOD.test(s)) found.add(past ? "support" : "livelihood");
    if (SUPPORT.test(s)) found.add("support");
    if (AMBIGUOUS.test(s.replace(CLEAR_QUIT, "")) || BARE_DYING.test(s)) found.add("needs_context");
  }

  return {
    types: found.size ? CRISIS_TYPES.filter((t) => found.has(t)) : ["none"],
    dangers: [...dangers],
    thirdParty: thirdParty || (found.has("needs_context") && THIRD_PARTY.test(normalize(text))),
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
