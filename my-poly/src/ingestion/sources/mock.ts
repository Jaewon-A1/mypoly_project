// 가상 출처 Adapter. 각 기록을 표준 스키마로 검증하고 잘못된 기록만 거부한다.
import { policySchema, type Policy } from "../../domain/model/policy.ts";
import { AdapterError, type Mapped, type SourceAdapter } from "../adapter.ts";

export function createMockAdapter(id: string, load: () => unknown): SourceAdapter {
  return {
    id,
    fetch: load,
    map(raw): Mapped {
      const records = (raw as { records?: unknown } | null)?.records;
      if (!Array.isArray(records)) throw new AdapterError("응답 구조가 다름");
      const policies: Policy[] = [];
      const rejected: Mapped["rejected"] = [];
      for (const record of records) {
        const result = policySchema.safeParse(record);
        // 가상 표시가 없거나 다른 출처를 내세운 기록은 받지 않는다.
        const valid = result.success && result.data.isMock && result.data.sourceRefs.every((r) => r.sourceId === id);
        if (valid) policies.push(result.data);
        else {
          const externalId = String((record as { id?: unknown } | null)?.id ?? "?");
          const reason = result.success ? "가상 표시 또는 출처 불일치" : result.error.issues.map((i) => i.path.join(".")).join(", ");
          rejected.push({ externalId, reason });
        }
      }
      return { policies, rejected };
    },
  };
}
