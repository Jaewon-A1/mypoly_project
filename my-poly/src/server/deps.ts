// 실행 환경의 저장소 조립. 어느 저장소든 가상 데이터만 쓴다. DB가 실패해도 Mock으로 대신하지 않는다.
import { MOCK_MEDIAN_INCOME } from "../../data/mock/medianIncome.ts";
import { createMockAdapters, createMockRegistry } from "../../data/mock/index.ts";
import { MOCK_REGIONS } from "../../data/mock/regions.ts";
import { regionDirectory } from "../domain/region.ts";
import { seoulNow } from "../domain/recruit.ts";
import { parseServerEnv } from "../shared/env.ts";
import type { ApiDeps } from "./api.ts";
import { createDbRepository } from "./repositories/db.ts";
import { createMockRepository, type PolicyRepository } from "./repositories/mock.ts";
import { createPgStore, createPool } from "./repositories/pg.ts";

let database: PolicyRepository | undefined;

export function serverDeps(): ApiDeps {
  const env = parseServerEnv(process.env);
  return {
    repository: env.POLICY_REPOSITORY === "db"
      // 접속 풀은 요청마다 만들지 않는다.
      ? (database ??= createDbRepository(createPgStore(createPool(env.DATABASE_URL!)), "mock"))
      : createMockRepository(createMockAdapters(), createMockRegistry()),
    context: { regions: regionDirectory(MOCK_REGIONS), medianIncome: MOCK_MEDIAN_INCOME },
    now: () => seoulNow(),
  };
}
