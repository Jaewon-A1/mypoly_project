// PGlite에 실제로 저장한 데이터를 공개 뷰에서 읽어 저장소·매칭 엔진·API에 연결한다.
// 접속 드라이버(PolicyStore의 운영 구현)는 아직 없으므로 이 store는 시험용이다.
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createMockAdapters, createMockRegistry, MOCK_SOURCES } from "../../data/mock/index.ts";
import { match } from "../../src/domain/match.ts";
import { permissionSchema } from "../../src/domain/model/source.ts";
import { createRegistry } from "../../src/ingestion/registry.ts";
import { buildSummarizeRequest } from "../../src/server/ai/summary.ts";
import { getPolicy, listPolicies, matchPolicies } from "../../src/server/api.ts";
import { createDbRepository } from "../../src/server/repositories/db.ts";
import { createMockRepository } from "../../src/server/repositories/mock.ts";
import { ctx, f, profile, type ProfileInput, U1 } from "../helpers.ts";
import { freshDb, pgliteStore } from "./pglite.ts";

let db: PGlite;
beforeAll(async () => { db = await freshDb({ seed: true }); }, 60_000);
afterAll(async () => { await db.close(); });

const PEOPLE: ProfileInput[] = [
  {},
  U1,
  { ...U1, interests: ["housing", "finance"] },
  { age: f(25), residenceRegion: f("GG-ANYANG"), employmentStatus: f("not_working"), interests: ["jobs"] },
  { age: f(31), residenceRegion: f("SEOUL-MAPO"), employmentStatus: f("working"), workTypes: f(["freelancer"]), interests: ["finance", "housing"] },
  { age: f(24), residenceRegion: f("JG-GWANGSAN"), enrollmentStatus: f("enrolled"), enrollmentLevel: f("university"), householdSize: f(1), householdIncome: f({ min: 0, max: 0, period: "monthly" as const }), goals: ["move_out"] },
  { age: f(19), residenceRegion: f("SEOUL-MAPO") },
  { age: f(45), residenceRegion: f("GG-ANYANG"), interests: ["culture"] },
];

const mock = (registry = createMockRegistry()) => createMockRepository(createMockAdapters(), registry).load();
const fromDb = () => createDbRepository(pgliteStore(db), "mock").load();
const deps = (repository: Parameters<typeof listPolicies>[1]["repository"]) => ({ repository, context: ctx, now: () => ctx.now });

async function changed(sql: string, check: () => Promise<void>) {
  await db.exec(sql);
  try {
    await check();
  } finally {
    await db.close();
    db = await freshDb({ seed: true });
  }
}

describe("PGlite 저장소와 Mock 저장소", () => {
  test("읽기 역할로 읽은 정책이 표준 모델로 똑같이 돌아온다", async () => {
    const result = await fromDb();
    expect(result.status).toBe("ok");
    expect(result.policies).toEqual(mock().policies);
  });

  test("자격·모집 상태·맞춤도·분류·다른 지역·순서·근거가 같다", async () => {
    const policies = (await fromDb()).policies;
    const seen = new Set<string>();
    for (const person of PEOPLE) {
      const actual = match(profile(person), policies, ctx);
      expect(actual).toEqual(match(profile(person), mock().policies, ctx));
      for (const key of Object.keys(actual)) seen.add(key);
    }
    expect(seen.size).toBeGreaterThan(0);
  });

  test("DB가 행을 다른 순서로 돌려줘도 매칭 결과가 같다", async () => {
    const reversed = [...(await fromDb()).policies].reverse();
    for (const person of PEOPLE) expect(match(profile(person), reversed, ctx)).toEqual(match(profile(person), mock().policies, ctx));
  });

  test("API 응답(목록·상세·매칭)이 같다", async () => {
    const mockRepo = createMockRepository(createMockAdapters(), createMockRegistry());
    const dbRepo = createDbRepository(pgliteStore(db), "mock");
    const calls = [
      (r: typeof dbRepo | typeof mockRepo) => listPolicies(new Request("http://t/api/policies?pageSize=50"), deps(r)),
      (r: typeof dbRepo | typeof mockRepo) => getPolicy("B01", deps(r)),
      (r: typeof dbRepo | typeof mockRepo) => getPolicy("M08", deps(r)),
      (r: typeof dbRepo | typeof mockRepo) => getPolicy("M19", deps(r)),
      (r: typeof dbRepo | typeof mockRepo) => matchPolicies(new Request("http://t/api/match", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ profile: U1 }),
      }), deps(r)),
    ];
    for (const call of calls) {
      const [a, b] = [await call(dbRepo), await call(mockRepo)];
      expect([a.status, await a.json()]).toEqual([200, await b.json()]);
    }
  });

  test("한 출처의 게시 권한을 철회하면 병합 정책에서 그 출처의 정보가 빠진다", async () => {
    await changed("update mypoly.source_permissions set status = 'forbidden' where source_id = 'MOCK-B' and permission = 'publish'", async () => {
      const registry = createMockRegistry();
      registry.setPermission("MOCK-B", "publish", permissionSchema.parse({ status: "forbidden" }));
      const result = await fromDb();
      expect(result.policies).toEqual(mock(registry).policies);
      expect(result.policies.flatMap((p) => p.sourceRefs.map((r) => r.sourceId))).not.toContain("MOCK-B");
    });
  }, 60_000);

  test("검수 수준이 내려간 조건이 있는 정책은 A로 분류되지 않는다", async () => {
    const isA = async () => JSON.stringify(match(profile(U1), (await fromDb()).policies, ctx));
    const before = await isA();
    const target = (match(profile(U1), (await fromDb()).policies, ctx) as unknown as { groups: { A: { policyId: string }[] } }).groups.A[0]!.policyId;
    for (const level of [1, 3]) {
      await changed(`begin;
        update mypoly.policies set eligibility_completeness = 'partial', review_status = 'needs_rereview' where id = '${target}';
        update mypoly.policy_conditions set verification_level = ${level} where policy_id = '${target}' and node_type = 'condition';
        commit;`, async () => {
        const after = match(profile(U1), (await fromDb()).policies, ctx) as unknown as { groups: { A: { policyId: string }[] } };
        expect(after.groups.A.map((r) => r.policyId)).not.toContain(target);
        expect(await isA()).not.toBe(before);
      });
    }
  }, 120_000);
});

test("DB에서 읽은 정책도 외부 AI 전송 권한이 없으면 요약 요청에 담지 않는다 (V-38, 가상 제공자 요청 구성까지)", async () => {
  const policies = (await fromDb()).policies;
  const result = match(profile(U1), policies, ctx);
  const build = (allow: boolean) => {
    const registry = createRegistry(MOCK_SOURCES.map((s) => (allow
      ? { ...s, permissions: { ...s.permissions, ai_transfer: { status: "allowed" as const, evidence: "[가상]", checkedAt: "2026-12-07" } } }
      : s)));
    return buildSummarizeRequest(profile(U1), result, policies, registry, ctx.regions);
  };
  expect(build(false).policies).toEqual([]);
  expect(build(true).policies.length).toBeGreaterThan(0);
});

describe("DB 장애", () => {
  const UNAVAILABLE = { status: "unavailable", policies: [] };
  const load = (kind: "mock" | "real" = "mock") => createDbRepository(pgliteStore(db), kind).load();

  test("빈 DB(환경 미설정)와 Migration 전 DB는 사용 불가", async () => {
    const empty = await freshDb();
    expect(await createDbRepository(pgliteStore(empty), "mock").load()).toEqual(UNAVAILABLE);
    await empty.exec("insert into mypoly.environment (data_kind) values ('mock')");
    expect(await createDbRepository(pgliteStore(empty), "mock").load()).toEqual(UNAVAILABLE);
    await empty.exec("drop schema mypoly cascade");
    expect(await createDbRepository(pgliteStore(empty), "mock").load()).toEqual(UNAVAILABLE);
    await empty.close();
  }, 60_000);

  test("실제 데이터를 기대하는데 가상 DB면 대신 쓰지 않는다", async () => {
    expect(await load("real")).toEqual(UNAVAILABLE);
  });

  test("권한 오류·조회 실패는 사용 불가이며 API는 503, 오류 내용을 내보내지 않는다", async () => {
    await changed("revoke select on mypoly.published_conditions from mypoly_reader", async () => {
      expect(await load()).toEqual(UNAVAILABLE);
      const res = await listPolicies(new Request("http://t/api/policies"), deps(createDbRepository(pgliteStore(db), "mock")));
      expect(res.status).toBe(503);
      expect(await res.text()).not.toMatch(/mypoly|permission denied|published_/);
    });
    // 조회 실패 뒤에도 접속은 정상 상태로 돌아온다 (트랜잭션이 남지 않음).
    expect((await load()).status).toBe("ok");
  }, 60_000);

  test("닫힌 접속", async () => {
    const closed = await freshDb();
    await closed.close();
    expect(await createDbRepository(pgliteStore(closed), "mock").load()).toEqual(UNAVAILABLE);
  }, 60_000);
});
