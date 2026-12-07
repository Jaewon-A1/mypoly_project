// 화면의 지역 선택지. 지금은 일부 지역만 담은 체험용 표본이며 공식 행정구역 목록이 아니다.
import { MOCK_REGIONS } from "../../data/mock/regions.ts";
import type { RegionOption } from "../shared/find.ts";

export function regionOptions(): RegionOption[] {
  return MOCK_REGIONS.filter((r) => !r.successors).map(({ code, name, level, parent }) => ({ code, name, level, parent }));
}
