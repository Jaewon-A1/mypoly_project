// Mock 정책 저장소. 가상 출처만 다루며, 노출 권한이 없는 출처의 정책은 돌려주지 않는다 (AC-17-1).
import type { Policy } from "../../domain/model/policy.ts";
import { collect, type SourceAdapter } from "../../ingestion/adapter.ts";
import { dedupe } from "../../ingestion/dedupe.ts";
import type { Registry } from "../../ingestion/registry.ts";

export type LoadResult =
  | { status: "ok" | "partial"; policies: Policy[] }
  /** 쓸 수 있는 출처가 없음. "맞는 정책 없음"과 구분한다 (AC-17-4). */
  | { status: "unavailable"; policies: [] };

/** Mock은 바로, 데이터베이스는 비동기로 답한다. 호출하는 쪽은 await 한다. */
export type PolicyRepository = { load: () => LoadResult | Promise<LoadResult> };

export function createMockRepository(adapters: SourceAdapter[], registry: Registry): { load: () => LoadResult } {
  return {
    load() {
      const usable = adapters.filter((a) => registry.get(a.id)?.isMock && registry.canServe(a.id));
      const { records, failed, skipped } = collect(usable, registry);
      if (usable.length - failed.length - skipped.length <= 0) return { status: "unavailable", policies: [] };
      // 권한이 있는 출처의 기록만으로 병합하므로, 권한을 잃은 출처의 값은 자동으로 빠진다.
      return { status: failed.length ? "partial" : "ok", policies: dedupe(records, registry).policies };
    },
  };
}
