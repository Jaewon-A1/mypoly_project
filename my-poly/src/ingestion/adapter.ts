// 출처 Adapter 계약 (fallback 4.1). 권한 검사와 저장은 Adapter 밖에서 하며 Adapter끼리 참조하지 않는다.
import type { Policy } from "../domain/model/policy.ts";
import type { Registry } from "./registry.ts";

export type Rejected = { externalId: string; reason: string };
export type Mapped = { policies: Policy[]; rejected: Rejected[] };

export type SourceAdapter = {
  id: string;
  fetch: () => unknown;
  /** 표준 구조로 변환한다. 응답 구조가 바뀌면 AdapterError를 던진다. */
  map: (raw: unknown) => Mapped;
};

export class AdapterError extends Error {
  override name = "AdapterError";
}

export type Collected = {
  records: { sourceId: string; policy: Policy }[];
  skipped: string[];
  failed: string[];
  rejected: (Rejected & { sourceId: string })[];
};

/** 수집 권한이 없는 출처는 호출하지 않는다. 한 출처의 실패는 다른 출처에 영향을 주지 않는다. */
export function collect(adapters: SourceAdapter[], registry: Registry): Collected {
  const out: Collected = { records: [], skipped: [], failed: [], rejected: [] };
  for (const adapter of adapters) {
    if (!registry.can(adapter.id, "collect")) {
      out.skipped.push(adapter.id);
      continue;
    }
    try {
      const { policies, rejected } = adapter.map(adapter.fetch());
      out.records.push(...policies.map((policy) => ({ sourceId: adapter.id, policy })));
      out.rejected.push(...rejected.map((r) => ({ ...r, sourceId: adapter.id })));
    } catch {
      // 오류 내용에는 원본 값이 있을 수 있어 출처 ID만 남긴다.
      out.failed.push(adapter.id);
    }
  }
  return out;
}
