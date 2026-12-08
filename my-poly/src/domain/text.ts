// 원문 비교에서 의미가 같다고 보는 범위. DB의 mypoly.squash와 같다: NFC와 연속 공백·줄바꿈 정리뿐이다.
export const squash = (text: string): string => text.normalize("NFC").replace(/[ \t\r\n\f\v]+/g, " ").trim();

/** 근거 인용문이 원문 항목에 있는가 (공백 정리 후) */
export const quotedIn = (field: string | undefined, quote: string): boolean => {
  const needle = squash(quote);
  return needle !== "" && field !== undefined && squash(field).includes(needle);
};
