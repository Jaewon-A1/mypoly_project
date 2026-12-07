// [가상] 기준 중위소득 표. 실제 고시 금액이 아니다. official=false이므로 가상 정책에만 적용된다.
// 실제 값은 연도·가구원 수별 공식 고시를 출처와 함께 등록해야 한다.
import type { MedianIncomeTable } from "../../src/domain/eligibility.ts";

export const MOCK_MEDIAN_INCOME: MedianIncomeTable = {
  official: false,
  source: "[가상] 테스트용 표",
  rows: [2_000_000, 3_000_000, 4_000_000, 5_000_000].map((monthlyAmount, i) => ({
    year: 2026,
    householdSize: i + 1,
    monthlyAmount,
  })),
};
