// [가상] 지역 표본. MyPoly 표본 코드이며 공식 행정구역 코드가 아니다.
// 개편 전후 관계는 matching-spec 7.4의 가정이며 공식 자료로 확인해야 한다.
import type { Region } from "../../src/domain/region.ts";

const sido = (code: string, name: string): Region => ({ code, name, level: "sido", parent: null });
const sigungu = (code: string, name: string, parent: string): Region => ({ code, name, level: "sigungu", parent });

export const MOCK_REGIONS: Region[] = [
  sido("GG", "경기도"),
  sigungu("GG-ANYANG", "안양시", "GG"),
  sigungu("GG-GUNPO", "군포시", "GG"),
  sigungu("GG-UIWANG", "의왕시", "GG"),
  sigungu("GG-GWANGMYEONG", "광명시", "GG"),
  sigungu("GG-SUWON", "수원시", "GG"),
  { code: "GG-SUWON-JANGAN", name: "장안구", level: "district", parent: "GG-SUWON" },
  sido("SEOUL", "서울특별시"),
  sigungu("SEOUL-MAPO", "마포구", "SEOUL"),
  sido("DAEGU", "대구광역시"),
  sido("INCHEON", "인천광역시"),
  sigungu("INCHEON-JEMULPO", "제물포구", "INCHEON"),
  sigungu("INCHEON-YEONGJONG", "영종구", "INCHEON"),
  sido("JG", "전남광주통합특별시"),
  sigungu("JG-GWANGSAN", "광산구", "JG"),
  sigungu("JG-SUNCHEON", "순천시", "JG"),
  sido("SEJONG", "세종특별자치시"),
  // 폐지된 옛 지역
  {
    code: "OLD-GWANGJU", name: "(옛) 광주광역시", level: "sido", parent: null,
    successors: [{ code: "JG-GWANGSAN", relation: "contains" }],
  },
  {
    code: "OLD-INCHEON-JUNG", name: "(옛) 인천 중구", level: "sigungu", parent: "INCHEON",
    successors: [
      { code: "INCHEON-JEMULPO", relation: "partial" },
      { code: "INCHEON-YEONGJONG", relation: "contains" },
    ],
  },
];
