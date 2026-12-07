// [가상] 정책 표본. 사례 설명은 data/mock/README.md. 날짜 기준은 2026-12-07.
import type { PolicyInput } from "../../src/domain/model/policy.ts";
import { age, cond, lives, nationwide, notWorking, policy, textOnly } from "./build.ts";

const youth = (id: string) => age(`${id}-age`, 19, 34);
const WON = 10_000;

const main: PolicyInput[] = [
  // 전국·지역·복수 지역
  policy("M01", "전국 청년 취업 준비 지원", {
    required: [youth("M01"), nationwide("M01-region"), notWorking("M01-job")],
    situationTags: ["not_working"], goalTags: ["get_job"], delivery: "online",
  }),
  policy("M02", "경기 청년 구직 수당", {
    required: [
      youth("M02"), lives("M02-region", ["GG"]), notWorking("M02-job"),
      cond("M02-income", "income", { basis: "household", method: "median_ratio", max: 150, year: 2026 }),
    ],
    situationTags: ["not_working"],
  }),
  policy("M03", "전국 청년 문화 이용권", {
    categoryPrimary: "culture", required: [youth("M03"), nationwide("M03-region")], delivery: "online",
  }),
  policy("M04", "봄학기 면접 준비 교실", {
    required: [youth("M04"), nationwide("M04-region"), notWorking("M04-job")], situationTags: ["not_working"],
    apply: { periodType: "fixed", start: "2027-03-01", end: "2027-03-31" },
  }),
  policy("M05", "27세 이상 경력 전환 지원", { required: [age("M05-age", 27), nationwide("M05-region")] }),
  policy("M06", "서울 청년 일자리 지원", { required: [lives("M06-region", ["SEOUL"])], situationTags: ["not_working"] }),
  policy("M07", "초기 사회진입 지원", { required: [age("M07-age", 19, 24), nationwide("M07-region")] }),
  policy("M08", "안양·군포 청년 월세 지원", {
    categoryPrimary: "housing", goalTags: ["move_out"],
    required: [
      youth("M08"), lives("M08-region", ["GG-ANYANG", "GG-GUNPO"]),
      cond("M08-housing", "housing", { types: ["monthly_rent"], noHome: true }),
    ],
  }),
  policy("M09", "광명 청년 면접 정장 대여", { required: [youth("M09"), lives("M09-region", ["GG-GWANGMYEONG"])] }),

  // 소득·자산
  policy("M10", "연소득 기준 자산 형성 통장", {
    categoryPrimary: "finance",
    required: [cond("M10-income", "income", { basis: "personal", method: "amount", max: 3600 * WON, period: "annual" })],
  }),
  policy("M11", "개인 월소득 기준 교통비 지원", {
    categoryPrimary: "finance",
    required: [cond("M11-income", "income", { basis: "personal", method: "amount", max: 200 * WON, period: "monthly" })],
  }),
  policy("M12", "가구 월소득 기준 학자금 이자 지원", {
    categoryPrimary: "education",
    required: [cond("M12-income", "income", { basis: "household", method: "amount", max: 400 * WON, period: "monthly" })],
  }),
  policy("M13", "건강보험료 기준 의료비 지원", {
    categoryPrimary: "welfare",
    required: [cond("M13-income", "income", { basis: "personal", method: "health_premium", max: 10 * WON })],
  }),
  policy("M14", "자산 기준 보증금 대출 이자 지원", {
    categoryPrimary: "housing",
    required: [youth("M14"), cond("M14-asset", "asset", { basis: "personal", max: 5000 * WON })],
  }),

  // 취업·근로 형태·학력·학적
  policy("M15", "재직 청년 장기근속 지원", {
    situationTags: ["working"],
    required: [cond("M15-job", "employment", { employmentStatus: ["working"], workTypes: ["regular", "fixed_term"] })],
  }),
  policy("M16", "프리랜서 소득 안정 상담", {
    required: [cond("M16-job", "employment", { workTypes: ["freelancer"] })],
  }),
  policy("M17", "대학 재학생 직무 체험", {
    categoryPrimary: "education", situationTags: ["student"],
    required: [cond("M17-edu", "education", { enrollmentStatus: ["enrolled", "on_leave"], enrollmentLevel: ["university"] })],
  }),
  policy("M18", "대졸 청년 취업 역량 과정", {
    categoryPrimary: "education", required: [cond("M18-edu", "education", { highestEducation: ["bachelor", "graduate_degree"] })],
  }),

  // 복합 조건·제외 조건
  policy("M19", "안양 거주 또는 재직 청년 지원", {
    required: [youth("M19"), { anyOf: [lives("M19-home", ["GG-ANYANG"]), lives("M19-work", ["GG-ANYANG"], {}, "workplace")] }],
    exclusions: [textOnly("M19-ex", "[가상] 공무원 제외")],
    completeness: "partial",
  }),
  policy("M20", "안양 거주·재직 청년 장려금", {
    categoryPrimary: "finance",
    required: [{ allOf: [lives("M20-home", ["GG-ANYANG"]), lives("M20-work", ["GG-ANYANG"], {}, "workplace")] }],
  }),
  policy("M21", "졸업생 대상 구직 지원(재학생 제외)", {
    required: [youth("M21")],
    exclusions: [cond("M21-ex", "education", { enrollmentStatus: ["enrolled", "on_leave"] })],
  }),
  policy("M22", "중복 수혜 제한 취업 장려금", {
    required: [youth("M22"), notWorking("M22-job")], situationTags: ["not_working"],
    exclusions: [textOnly("M22-ex", "[가상] 유사 사업 수혜자 제외")],
    completeness: "partial",
  }),

  // 모집 상태
  policy("M23", "지난 회차 취업 캠프", {
    required: [youth("M23")], apply: { periodType: "fixed", start: "2026-03-01", end: "2026-04-30" },
  }),
  policy("M24", "상시 모집 진로 상담", {
    required: [youth("M24"), nationwide("M24-region")], apply: { periodType: "always" }, situationTags: ["not_working"],
  }),
  policy("M25", "예산 소진 시까지 자격증 응시료", {
    categoryPrimary: "education", required: [youth("M25")],
    apply: { periodType: "unknown", text: "[가상] 예산 소진 시까지", budgetLimited: true },
  }),
  policy("M26", "선착순 이력서 첨삭", {
    required: [youth("M26")], apply: { periodType: "fixed", start: "2026-12-01", end: "2027-01-31", firstCome: true },
  }),
  policy("M27", "추가 모집 예정 취업 멘토링", {
    required: [youth("M27")],
    apply: { periodType: "fixed", start: "2026-09-01", end: "2026-10-31", extensionMentioned: true, text: "[가상] 추가 모집 가능" },
  }),

  // 불명확한 조건과 검증 수준 L0~L4
  policy("M28", "공고문 확인이 필요한 지원", {
    completeness: "unknown",
    required: [textOnly("M28-age", "[가상] 청년(공고문 참조)", "age")],
  }),
  policy("M29", "L0 원본만 받은 지원", {
    completeness: "partial",
    required: [{ id: "M29-age", kind: "age", constraintState: "unknown", structuredBy: "source", verificationLevel: 0 }],
  }),
  policy("M30", "L1 코드 변환 지원", {
    completeness: "partial", situationTags: ["not_working"],
    required: [notWorking("M30-job", { verificationLevel: 1, meaningConfirmed: true, structuredBy: "source" })],
  }),
  policy("M31", "L2 AI 추출 후보 지원", {
    completeness: "partial", situationTags: ["not_working"],
    required: [age("M31-age", 19, 34, { verificationLevel: 2, structuredBy: "ai" })],
  }),
  policy("M32", "L3 자동 검증 지원", {
    completeness: "partial", situationTags: ["not_working"],
    required: [
      age("M32-age", 19, 34, { verificationLevel: 3, structuredBy: "ai" }),
      notWorking("M32-job", { verificationLevel: 3, structuredBy: "ai" }),
    ],
  }),
  policy("M33", "L4 검수 완료 지원", { required: [youth("M33"), notWorking("M33-job")], situationTags: ["not_working"] }),

  // 지역의 불확실성·개편
  policy("M34", "지역 코드가 없는 지원", {
    categoryPrimary: "housing", operatorName: "[가상] 안양 청년센터",
    required: [cond("M34-region", "region", { basis: "residence", scope: "unknown" })],
  }),
  policy("M35", "수원 장안구 청년 지원", { categoryPrimary: "welfare", required: [lives("M35-region", ["GG-SUWON-JANGAN"])] }),
  policy("M36", "옛 광주 기준 청년 지원", { categoryPrimary: "welfare", required: [lives("M36-region", ["OLD-GWANGJU"])] }),
  policy("M37", "옛 인천 중구 기준 청년 지원", {
    categoryPrimary: "welfare", required: [lives("M37-region", ["OLD-INCHEON-JUNG"])],
  }),
  policy("M38", "다른 지역 신호만 있는 취업 지원", {
    completeness: "partial", situationTags: ["not_working"], regionSignal: ["DAEGU"],
    required: [age("M38-age", 19, 34, { verificationLevel: 1, assumed: true, structuredBy: "source" })],
  }),
  policy("M39", "거주 지역 신호가 있는 취업 지원", {
    completeness: "partial", situationTags: ["not_working"], regionSignal: ["GG-ANYANG"],
    required: [age("M39-age", 19, 34, { verificationLevel: 1, assumed: true, structuredBy: "source" })],
  }),

  // 특수 조건
  policy("M40", "장애 청년 취업 지원", { required: [youth("M40"), cond("M40-sensitive", "other", { sensitiveKey: "disability" })] }),
  policy("M41", "타 지역 청년도 이용하는 창업 공간", {
    type: "space", categoryPrimary: "startup", openToOtherRegionsFrom: "GG-GWANGMYEONG", delivery: "in_person",
    required: [youth("M41")],
  }),
  policy("M42", "청년센터 네트워킹 프로그램", {
    type: "program", categoryPrimary: "etc", required: [nationwide("M42-region")], delivery: "in_person",
  }),
  policy("M43", "전 국민 직업 훈련", {
    audience: "general", categoryPrimary: "education", required: [nationwide("M43-region")], delivery: "mixed",
  }),
  policy("M44", "병역 기간만큼 연장하는 지원", { required: [age("M44-age", 19, 34, {}, { extendedMax: 40 })] }),
  policy("M45", "출생연도 기준 지원", { required: [age("M45-age", 19, 34, {}, { basis: "birth_year" })] }),
  policy("M46", "창업 준비 청년 지원", {
    categoryPrimary: "startup", situationTags: ["startup"], goalTags: ["start_business"],
    required: [youth("M46"), cond("M46-job", "employment", { startupPreparing: true })],
  }),
  policy("M47", "6개월 이상 거주 청년 지원", {
    categoryPrimary: "finance",
    required: [cond("M47-region", "region", { basis: "residence", scope: "restricted", regionCodes: ["GG"], minResidenceMonths: 6 })],
  }),
  policy("M48", "출처 정보가 충돌하는 지원", {
    completeness: "partial", anomaly: "conflict", situationTags: ["not_working"],
    required: [age("M48-age", 19, 29, { anomaly: "conflict" })],
  }),
];

/** 운영기관 공고(우선순위 높음)를 흉내 낸 두 번째 가상 출처: 중복·충돌·다음 회차 */
const sourceB: PolicyInput[] = [
  // M01과 모든 항목이 같은 중복 → 자동 병합
  policy("B01", "전국 청년 취업 준비 지원", {
    required: [age("B01-age", 19, 34), nationwide("B01-region"), notWorking("B01-job")],
    situationTags: ["not_working"], goalTags: ["get_job"], delivery: "online",
  }, "MOCK-B"),
  // M07과 같은 사업인데 연령 상한이 다름 → 병합 후 conflict
  policy("B07", "초기 사회진입 지원", { required: [age("B07-age", 19, 29), nationwide("B07-region")] }, "MOCK-B"),
  // M01의 다음 해 회차 → 병합하지 않고 중복 후보
  policy("B02", "전국 청년 취업 준비 지원", {
    required: [age("B02-age", 19, 34), nationwide("B02-region")], programYear: 2027,
    apply: { periodType: "fixed", start: "2027-01-01", end: "2027-12-31" },
  }, "MOCK-B"),
];

const restricted = (sourceId: string, id: string, title: string) =>
  policy(id, title, { required: [age(`${id}-age`, 19, 34)] }, sourceId);

export const MOCK_RECORDS: Record<string, PolicyInput[]> = {
  "MOCK-A": main,
  "MOCK-B": sourceB,
  "MOCK-UNCONFIRMED": [restricted("MOCK-UNCONFIRMED", "R01", "권한 미확인 출처의 지원")],
  "MOCK-CONFLICTING": [restricted("MOCK-CONFLICTING", "R02", "약관이 충돌하는 출처의 지원")],
  "MOCK-OFF": [restricted("MOCK-OFF", "R03", "꺼진 출처의 지원")],
};
