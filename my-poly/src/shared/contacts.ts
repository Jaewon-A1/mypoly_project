// 긴급·상담 연락처. 고정 데이터이며 AI가 만들지 않는다 (AC-14-4). 확인 근거는 crisis-response-spec 5절.
export type Help = "self_harm" | "physical" | "violence" | "livelihood" | "support";

export type Contact = {
  tel: string;
  name: string;
  purpose: string;
  audience: string;
  hours: string;
  source: string;
  checkedAt: string;
  /** verified: 공식 페이지 원문으로 번호·용도·시간 확인 / partial: 일부만 확인 */
  status: "verified" | "partial";
  helps: Help[];
};

export const CONTACTS: Contact[] = [
  {
    tel: "109", name: "자살예방상담전화", purpose: "자살예방 상담", audience: "누구나", hours: "24시간",
    source: "https://www.129.go.kr/109", checkedAt: "2026-12-07", status: "verified", helps: ["self_harm", "support"],
  },
  {
    tel: "1577-0199", name: "정신건강 상담전화", purpose: "정신건강 상담", audience: "누구나", hours: "24시간",
    source: "https://www.129.go.kr/109", checkedAt: "2026-12-07", status: "partial", helps: ["self_harm", "support"],
  },
  {
    tel: "119", name: "구조·구급", purpose: "재난·구조·구급 신고", audience: "누구나", hours: "확인 중",
    source: "https://www.nfa.go.kr", checkedAt: "2026-12-07", status: "partial", helps: ["self_harm", "physical"],
  },
  {
    tel: "112", name: "범죄 긴급신고", purpose: "범죄 신고", audience: "누구나", hours: "확인 중",
    source: "https://www.mois.go.kr/frt/sub/a06/b10/emergencycall/screen.do", checkedAt: "2026-12-07",
    status: "partial", helps: ["violence"],
  },
  {
    tel: "1366", name: "여성긴급전화", purpose: "여성폭력 긴급 구조·보호·상담 (유료 통화)", audience: "여성폭력 피해",
    hours: "365일 24시간", source: "https://www.women1366.kr/?menuno=227", checkedAt: "2026-12-07",
    status: "verified", helps: ["violence"],
  },
  {
    tel: "129", name: "보건복지상담센터", purpose: "긴급복지 상담", audience: "전국 누구나 (무료 통화)",
    hours: "긴급지원 24시간", source: "https://www.129.go.kr/counsel/counsel01.do", checkedAt: "2026-12-07",
    status: "verified", helps: ["livelihood"],
  },
];

export const contactsFor = (helps: Help[]): Contact[] => CONTACTS.filter((c) => c.helps.some((h) => helps.includes(h)));

/** 지역 청년센터·전문 상담기관. 이용 권한과 공식 확인이 된 데이터가 생기면 채운다. */
export type LocalOrganization = {
  id: string; name: string; regionCode: string; kind: "youth_center" | "counseling";
  tel: string | null; url: string | null; source: string; checkedAt: string;
};
export const LOCAL_ORGANIZATIONS: LocalOrganization[] = [];
