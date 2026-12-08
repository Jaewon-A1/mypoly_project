// 데이터베이스 저장소. Mock 저장소와 같은 인터페이스이며 같은 권한 규칙과 병합을 적용한다.
// 접속 구현은 pg.ts. 조회에 실패해도 다른 데이터(가상 포함)로 대신하지 않는다.
import { dedupe, type SourceRecord } from "../../ingestion/dedupe.ts";
import { createRegistry } from "../../ingestion/registry.ts";
import { coalesce } from "./coalesce.ts";
import type { LoadResult } from "./mock.ts";
import { fromRows, type Snapshot, toSourceInput } from "./rows.ts";

export type PolicyStore = {
  /** 이 DB의 데이터 종류 (mypoly.environment) */
  dataKind: () => Promise<"mock" | "real">;
  /** published_* 뷰의 내용 */
  read: () => Promise<Snapshot>;
};

const UNAVAILABLE: LoadResult = { status: "unavailable", policies: [] };

/** 읽기 하나의 상한. 접속·질의 제한(pg.ts)보다 길다. */
const READ_LIMIT_MS = 12_000;

/** 같은 때의 조회를 합친다(coalesce.ts). 저장소 하나는 접근 범위 하나이므로 다른 범위와는 섞이지 않는다. */
export function createDbRepository(store: PolicyStore, expected: "mock" | "real"): { load: () => Promise<LoadResult> } {
  const { load } = createDbLoader(store, expected);
  return { load: coalesce(load, UNAVAILABLE, READ_LIMIT_MS) };
}

function createDbLoader(store: PolicyStore, expected: "mock" | "real"): { load: () => Promise<LoadResult> } {
  return {
    async load() {
      try {
        if ((await store.dataKind()) !== expected) return UNAVAILABLE;
        const data = await store.read();
        const wantMock = expected === "mock";
        // 가상과 실제가 섞여 있으면 일부만 쓰지 않고 전체를 쓰지 않는다.
        if (data.sources.some((s) => s.is_mock !== wantMock) || data.policies.some((p) => (p.data_origin === "mock") !== wantMock)) {
          return UNAVAILABLE;
        }
        const registry = createRegistry(data.sources.map((s) => toSourceInput(s, data.permissions)));
        // 뷰가 이미 거르지만 노출 직전에 한 번 더 확인한다 (AC-17-1).
        const visible = data.policies.filter((p) => p.publish_state === "published" && registry.canServe(p.source_id));
        if (!data.sources.some((s) => registry.canServe(s.id))) return UNAVAILABLE;

        const records: SourceRecord[] = [];
        let invalid = 0;
        for (const policy of visible) {
          const own = <T extends { policy_id: string }>(rows: T[]) => rows.filter((r) => r.policy_id === policy.id);
          const parsed = fromRows({
            policy, categories: own(data.categories), conditions: own(data.conditions), evidence: own(data.evidence),
          });
          if (parsed) records.push({ sourceId: policy.source_id, policy: parsed });
          else invalid++;
        }
        return { status: invalid ? "partial" : "ok", policies: dedupe(records, registry).policies };
      } catch {
        // 오류 내용에는 접속 정보가 있을 수 있어 버린다.
        return UNAVAILABLE;
      }
    },
  };
}
