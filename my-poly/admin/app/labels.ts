// 서버 화면과 브라우저 입력칸이 함께 쓰는 이름
export const KIND: Record<string, string> = {
  age: "연령", region: "지역", employment: "취업 상태", education: "학력·재학", income: "소득", asset: "자산", household: "가구", housing: "주거", other: "기타",
};
export const CONSTRAINT: Record<string, string> = {
  none: "제한 없음(확인됨)", specified: "값이 정해진 조건", text_only: "서술형 · 확인 필요", unknown: "정보 없음(미확인)",
};
export const GROUP: Record<string, string> = { all_of: "모두 충족 (AND)", any_of: "하나 이상 충족 (OR)" };
