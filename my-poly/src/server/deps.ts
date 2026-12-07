// 실행 환경의 저장소 조립. 실제 저장소는 Phase 5 승인 전까지 없고 항상 가상 데이터다.
import { MOCK_MEDIAN_INCOME } from "../../data/mock/medianIncome.ts";
import { createMockAdapters, createMockRegistry } from "../../data/mock/index.ts";
import { MOCK_REGIONS } from "../../data/mock/regions.ts";
import { regionDirectory } from "../domain/region.ts";
import { seoulNow } from "../domain/recruit.ts";
import { parseServerEnv } from "../shared/env.ts";
import type { ApiDeps } from "./api.ts";
import { createMockRepository } from "./repositories/mock.ts";

export function serverDeps(): ApiDeps {
  parseServerEnv(process.env); // POLICY_REPOSITORY는 현재 "mock"만 허용
  return {
    repository: createMockRepository(createMockAdapters(), createMockRegistry()),
    context: { regions: regionDirectory(MOCK_REGIONS), medianIncome: MOCK_MEDIAN_INCOME },
    now: () => seoulNow(),
  };
}
