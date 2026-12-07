// DB 저장소의 행 변환·권한·병합·매칭 동등성. **데이터베이스를 실행하지 않는다.**
// PolicyStore를 메모리로 흉내 내므로 SQL, 제약, 트리거, RLS는 검증하지 않는다.
import { describe, expect, test } from "vitest";
import { createMockAdapters, createMockRegistry } from "../../data/mock/index.ts";
import { match } from "../../src/domain/match.ts";
import { collect } from "../../src/ingestion/adapter.ts";
import { listPolicies } from "../../src/server/api.ts";
import { createDbRepository, type PolicyStore } from "../../src/server/repositories/db.ts";
import { createMockRepository } from "../../src/server/repositories/mock.ts";
import { fromRows, type Snapshot, sourceRows, toRows } from "../../src/server/repositories/rows.ts";
import { safely } from "../../src/server/safe.ts";
import { parseServerEnv } from "../../src/shared/env.ts";
import { ctx, f, u1, profile, type ProfileInput } from "../helpers.ts";

const records = () => {
  const registry = createMockRegistry();
  return collect(createMockAdapters(), registry).records.filter((r) => registry.can(r.sourceId, "store") && registry.can(r.sourceId, "process"));
};

/** Seed와 같은 내용을 담은 가짜 저장소. JSON을 거쳐 객체 공유를 끊는다. */
function snapshot(): Snapshot {
  const sources = createMockRegistry().list().map(sourceRows);
  const rows = records().map((r) => toRows(r.policy));
  return JSON.parse(JSON.stringify({
    sources: sources.map((s) => s.source), permissions: sources.flatMap((s) => s.permissions),
    policies: rows.map((r) => r.policy), categories: rows.flatMap((r) => r.categories),
    // 순서가 섞여 와도 position으로 복원해야 한다.
    conditions: rows.flatMap((r) => r.conditions).reverse(), evidence: rows.flatMap((r) => r.evidence).reverse(),
  })) as Snapshot;
}
const store = (data: Snapshot = snapshot(), kind: "mock" | "real" = "mock"): PolicyStore => ({
  dataKind: async () => kind,
  read: async () => data,
});
const mock = () => createMockRepository(createMockAdapters(), createMockRegistry()).load();

const PEOPLE: ProfileInput[] = [
  {},
  { age: f(25), residenceRegion: f("GG-ANYANG"), employmentStatus: f("not_working"), interests: ["jobs"] },
  { age: f(31), residenceRegion: f("SEOUL-MAPO"), employmentStatus: f("working"), workTypes: f(["freelancer"]), interests: ["finance", "housing"] },
  { age: f(24), residenceRegion: f("JG-GWANGSAN"), enrollmentStatus: f("enrolled"), enrollmentLevel: f("university"), householdSize: f(1), householdIncome: f({ min: 0, max: 0, period: "monthly" as const }), goals: ["move_out"] },
];

describe("행 변환", () => {
  test("모든 저장 대상 정책이 행으로 갔다가 똑같이 돌아온다", () => {
    for (const { policy } of records()) {
      const rows = JSON.parse(JSON.stringify(toRows(policy)));
      expect(fromRows(rows), policy.id).toEqual(policy);
    }
  });

  test("검증 수준·근거·검수 상태·조건 트리를 유지한다", () => {
    const m19 = records().find((r) => r.policy.id === "M19")!.policy;
    const rows = toRows(m19);
    expect(rows.conditions.map((c) => [c.node_id, c.node_type, c.parent_node_id])).toEqual([
      ["r0", "condition", null], ["r1", "any_of", null], ["r1.0", "condition", "r1"], ["r1.1", "condition", "r1"], ["x0", "condition", null],
    ]);
    expect(toRows(records().find((r) => r.policy.id === "M32")!.policy).conditions.map((c) => c.verification_level)).toEqual([3, 3]);
  });

  test("원문 근거의 출처는 정책 기록의 출처와 같다", () => {
    for (const r of records()) {
      expect(toRows(r.policy).evidence.filter((e) => e.source_id !== r.sourceId), r.policy.id).toEqual([]);
    }
  });

  test("병합된 정책은 저장하지 않는다", () => {
    const merged = mock().policies.find((p) => p.sourceRefs.length > 1)!;
    expect(() => toRows(merged)).toThrow();
  });
});

describe("DB 저장소와 Mock 저장소의 동등성", () => {
  test("같은 정책 목록과, 같은 사용자 조건에서 같은 매칭 결과", async () => {
    const db = await createDbRepository(store(), "mock").load();
    expect(db.status).toBe("ok");
    expect(db.policies).toEqual(mock().policies);
    for (const person of PEOPLE) expect(match(profile(person), db.policies, ctx)).toEqual(match(profile(person), mock().policies, ctx));
  });

  test("API가 DB 저장소로도 동작한다", async () => {
    const res = await listPolicies(new Request("http://t/api/policies?pageSize=50"), {
      repository: createDbRepository(store(), "mock"), context: ctx, now: () => ctx.now,
    });
    expect((await res.json()).total).toBe(49);
  });
});

describe("권한·검증·환경 분리 (저장소 계층)", () => {
  const load = async (change: (d: Snapshot) => void, kind: "mock" | "real" = "mock") => {
    const data = snapshot();
    change(data);
    return createDbRepository(store(data, kind), "mock").load();
  };
  const publish = (d: Snapshot, source: string) => d.permissions.find((p) => p.source_id === source && p.permission === "publish")!;

  test("권한이 미확인으로 바뀐 출처는 노출되지 않고 병합에서도 빠진다", async () => {
    const r = await load((d) => { publish(d, "MOCK-B").status = "unconfirmed"; });
    expect(r.policies.map((p) => p.id)).not.toContain("B01");
    expect(r.policies.find((p) => p.id === "M07")!.anomaly).toBe("none");
  });

  test("보류(held) 정책은 나오지 않는다", async () => {
    const r = await load((d) => { d.policies.find((p) => p.id === "M02")!.publish_state = "held"; });
    expect(r.policies.map((p) => p.id)).not.toContain("M02");
  });

  test("잘못된 행은 고쳐 쓰지 않고 빼며 partial로 알린다", async () => {
    for (const change of [
      (d: Snapshot) => { d.policies.find((p) => p.id === "M02")!.source_url = "javascript:alert(1)"; },
      (d: Snapshot) => { d.conditions.find((c) => c.policy_id === "M02")!.verification_level = 2; },
      (d: Snapshot) => { d.evidence = d.evidence.filter((e) => e.policy_id !== "M02"); },
    ]) {
      const r = await load(change);
      expect([r.status, r.policies.some((p) => p.id === "M02")]).toEqual(["partial", false]);
    }
  });

  test("가상·실제가 섞이거나 환경이 다르면 전부 사용 불가", async () => {
    expect((await load((d) => { d.policies[0]!.data_origin = "official"; })).status).toBe("unavailable");
    expect((await load((d) => { d.sources[0]!.is_mock = false; })).status).toBe("unavailable");
    expect((await load(() => {}, "real")).status).toBe("unavailable");
  });

  test("DB 조회 실패는 가상 데이터로 대신하지 않는다", async () => {
    const broken: PolicyStore = { dataKind: async () => "real", read: async () => { throw new Error("postgres://user:secret@host"); } };
    expect(await createDbRepository(broken, "real").load()).toEqual({ status: "unavailable", policies: [] });
  });

  test("DB 저장소 설정은 아직 받지 않는다 (조용히 mock으로 바꾸지 않음)", () => {
    expect(() => parseServerEnv({ POLICY_REPOSITORY: "supabase" })).toThrow("POLICY_REPOSITORY");
  });

  test("처리되지 않은 예외는 내용 없이 500", async () => {
    const res = await safely(() => { throw new Error("사용자가 적은 문장"); });
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("사용자가");
    expect((await safely(() => new Response("ok"))).status).toBe(200);
    expect(u1().age?.value).toBe(25);
  });
});
