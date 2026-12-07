// 가상 출처 등록부와 Adapter. 실제 정책 데이터를 포함하지 않는다.
import type { SourceInput } from "../../src/domain/model/source.ts";
import { createMockAdapter } from "../../src/ingestion/sources/mock.ts";
import { createRegistry } from "../../src/ingestion/registry.ts";
import { MOCK_RECORDS } from "./policies.ts";

const allowed = { status: "allowed" as const, evidence: "[가상] 지어낸 데이터", checkedAt: "2026-12-07" };
const full = { collect: allowed, store: allowed, process: allowed, publish: allowed };

export const MOCK_SOURCES: SourceInput[] = [
  { id: "MOCK-A", name: "[가상] 통합 출처", isMock: true, enabled: true, authority: 2, permissions: full },
  { id: "MOCK-B", name: "[가상] 운영기관 공고", isMock: true, enabled: true, authority: 3, permissions: full },
  {
    id: "MOCK-UNCONFIRMED", name: "[가상] 권한 미확인 출처", isMock: true, enabled: true,
    permissions: { collect: allowed, publish: { status: "unconfirmed" } },
  },
  {
    id: "MOCK-CONFLICTING", name: "[가상] 약관 충돌 출처", isMock: true, enabled: true,
    permissions: { collect: allowed, publish: { status: "conflicting" } },
  },
  { id: "MOCK-OFF", name: "[가상] 꺼진 출처", isMock: true, enabled: false, permissions: full },
];

export const createMockRegistry = () => createRegistry(MOCK_SOURCES);
export const createMockAdapters = () =>
  Object.entries(MOCK_RECORDS).map(([id, records]) => createMockAdapter(id, () => ({ records })));
