// 출처 권한, Adapter, 중복, 온통청년 표준 변환. 실제 API를 호출하지 않는다.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { createMockAdapters, createMockRegistry, MOCK_SOURCES } from "../../data/mock/index.ts";
import { MOCK_RECORDS } from "../../data/mock/policies.ts";
import { age } from "../../data/mock/build.ts";
import { evaluatePolicy } from "../../src/domain/match.ts";
import { leaves, policySchema } from "../../src/domain/model/policy.ts";
import { PERMISSIONS } from "../../src/domain/model/source.ts";
import { collect } from "../../src/ingestion/adapter.ts";
import { dedupe } from "../../src/ingestion/dedupe.ts";
import { createRegistry, REAL_SOURCES } from "../../src/ingestion/registry.ts";
import { createMockAdapter } from "../../src/ingestion/sources/mock.ts";
import { toCanonical } from "../../src/ingestion/sources/youthcenter/adapter.ts";
import { createMockRepository } from "../../src/server/repositories/mock.ts";
import { interpret } from "../../scripts/youthcenter/client.ts";
import { mapPolicy } from "../../scripts/youthcenter/map.ts";
import { ctx, f, u1 } from "../helpers.ts";

const load = (registry = createMockRegistry(), adapters = createMockAdapters()) => createMockRepository(adapters, registry).load();
const ids = (result: ReturnType<typeof load>) => result.policies.map((p) => p.id);

describe("출처 권한 (FR-17)", () => {
  test("AC-17-1 V-36 권한 미확인·충돌·꺼진 출처는 노출 0", () => {
    const shown = ids(load());
    expect(shown).toContain("M02");
    for (const blocked of ["R01", "R02", "R03"]) expect(shown).not.toContain(blocked);
  });

  test("새로 추가한 출처는 아무것도 할 수 없다. 실제 출처도 전부 불허", () => {
    const fresh = createRegistry([{ id: "NEW", name: "새 출처" }, ...REAL_SOURCES]);
    for (const s of fresh.list()) for (const p of PERMISSIONS) expect(fresh.can(s.id, p), `${s.id}.${p}`).toBe(false);
    for (const s of REAL_SOURCES) fresh.setEnabled(s.id, true);
    for (const s of REAL_SOURCES) for (const p of PERMISSIONS) expect(fresh.can(s.id, p)).toBe(false);
    expect(fresh.can("UNKNOWN", "publish")).toBe(false);
  });

  test("실제 출처의 기록은 Mock 저장소가 다루지 않는다", () => {
    const registry = createRegistry([
      ...MOCK_SOURCES,
      { id: "S01", name: "x", enabled: true, permissions: { collect: { status: "allowed", evidence: "e", checkedAt: "2026-12-07" }, publish: { status: "allowed", evidence: "e", checkedAt: "2026-12-07" } } },
    ]);
    let called = false;
    const real = createMockAdapter("S01", () => ((called = true), { records: [] }));
    load(registry, [...createMockAdapters(), real]);
    expect(called).toBe(false);
  });

  test("AC-17-2 V-37 V-38 저장·AI 전송 권한은 따로이며 기본 불허 (검사 함수 수준)", () => {
    const registry = createMockRegistry();
    expect(registry.can("MOCK-A", "store")).toBe(true);
    expect(registry.can("MOCK-A", "ai_transfer")).toBe(false);
    expect(registry.can("MOCK-UNCONFIRMED", "store")).toBe(false);
  });

  test("AC-17-3 V-34 출처를 끄면 호출하지 않고 다른 출처는 정상", () => {
    const registry = createMockRegistry();
    registry.setEnabled("MOCK-A", false);
    let calls = 0;
    const adapters = createMockAdapters().map((a) => (a.id === "MOCK-A" ? { ...a, fetch: () => (calls++, a.fetch()) } : a));
    const r = load(registry, adapters);
    expect(calls).toBe(0);
    expect(ids(r)).toEqual(["B01", "B02", "B07"]);
  });

  test("AC-17-3 V-35 한 출처의 장애·구조 변경은 그 출처만 실패", () => {
    for (const broken of [() => { throw new Error("down"); }, () => ({ items: [] })]) {
      const adapters = createMockAdapters().map((a) => (a.id === "MOCK-B" ? createMockAdapter("MOCK-B", broken) : a));
      const r = load(createMockRegistry(), adapters);
      expect(r.status).toBe("partial");
      expect(ids(r)).toContain("M02");
      expect(ids(r)).toContain("M01"); // B 출처가 빠지면 M01은 병합되지 않고 그대로 남는다
    }
  });

  test("AC-17-4 쓸 수 있는 출처가 없으면 unavailable (결과 없음과 구분)", () => {
    const registry = createMockRegistry();
    for (const id of ["MOCK-A", "MOCK-B"]) registry.setEnabled(id, false);
    expect(load(registry)).toEqual({ status: "unavailable", policies: [] });
  });

  test("AC-17-5 허용에는 근거와 확인일이 필요하고 이력이 남는다", () => {
    const registry = createMockRegistry();
    expect(() => registry.setPermission("MOCK-OFF", "publish", { status: "allowed" })).toThrow();
    registry.setPermission("MOCK-A", "publish", { status: "forbidden", evidence: "[가상] 답변", checkedAt: "2026-12-07" });
    expect(registry.history()).toEqual([{ sourceId: "MOCK-A", permission: "publish", status: "forbidden", evidence: "[가상] 답변", checkedAt: "2026-12-07" }]);
    expect(ids(load(registry))).not.toContain("M08");
  });

  test("권한을 잃은 출처의 값은 병합 결과에서 빠진다", () => {
    const registry = createMockRegistry();
    registry.setPermission("MOCK-B", "publish", { status: "unconfirmed" });
    const m07 = load(registry).policies.find((p) => p.id === "M07")!;
    expect([m07.anomaly, m07.sourceRefs.length]).toEqual(["none", 1]);
  });
});

describe("Adapter와 중복", () => {
  test("Mock 53건 중 잘못된 기록 0, 잘못된 기록은 그 건만 거부", () => {
    const ok = collect(createMockAdapters(), createMockRegistry());
    expect([ok.records.length, ok.rejected.length]).toEqual([53, 0]);
    const good = MOCK_RECORDS["MOCK-A"]![0]!;
    const bad = createMockAdapter("MOCK-A", () => ({
      records: [good, { ...good, id: "no-title", title: "" }, { ...good, id: "not-mock", isMock: false }, { ...good, id: "bad-age", eligibility: { completeness: "complete", required: [age("a", 40, 20)] } }, null],
    }));
    const r = collect([bad], createMockRegistry());
    expect(r.records.map((x) => x.policy.id)).toEqual(["M01"]);
    expect(r.rejected.map((x) => x.externalId)).toEqual(["no-title", "not-mock", "bad-age", "?"]);
  });

  test("모든 Mock 정책은 [가상] 표시와 열리지 않는 주소를 가진다", () => {
    for (const record of Object.values(MOCK_RECORDS).flat()) {
      expect(record.title.startsWith("[가상] ")).toBe(true);
      expect(record.isMock).toBe(true);
      expect(record.sourceUrl).toMatch(/^https:\/\/example\.invalid\//);
    }
  });

  const merged = () => {
    const registry = createMockRegistry();
    return dedupe(collect(createMockAdapters(), registry).records.filter((r) => registry.can(r.sourceId, "publish")), registry);
  };

  test("전 항목이 같으면 우선순위 높은 출처 기준으로 병합, 원본 참조 보존", () => {
    const b01 = merged().policies.find((p) => p.id === "B01")!;
    expect(b01.sourceRefs.map((r) => r.sourceId)).toEqual(["MOCK-B", "MOCK-A"]);
    expect([b01.anomaly, b01.eligibility.completeness]).toEqual(["none", "complete"]);
    expect(merged().policies.map((p) => p.id)).not.toContain("M01");
  });

  test("회차(연도)가 다르면 병합하지 않고 중복 후보", () => {
    const r = merged();
    expect(r.policies.map((p) => p.id)).toContain("B02");
    expect(r.candidates).toContainEqual(["B01", "B02"]);
  });

  test("값이 없으면 자동 병합하지 않는다", () => {
    const base = policySchema.parse(MOCK_RECORDS["MOCK-A"]![0]);
    const records = ["MOCK-A", "MOCK-B"].map((sourceId) => ({
      sourceId,
      policy: { ...base, id: sourceId, round: null, sourceRefs: [{ sourceId, externalId: "1" }] },
    }));
    const r = dedupe(records, createMockRegistry());
    expect([r.policies.length, r.candidates.length]).toEqual([2, 1]);
  });

  test("같은 출처의 같은 원본 ID는 갱신", () => {
    const base = policySchema.parse(MOCK_RECORDS["MOCK-A"]![0]);
    const r = dedupe([{ sourceId: "MOCK-A", policy: base }, { sourceId: "MOCK-A", policy: { ...base, benefitText: "갱신" } }], createMockRegistry());
    expect(r.policies.map((p) => p.benefitText)).toEqual(["갱신"]);
  });
});

describe("온통청년 → 표준 구조 (가상 응답)", () => {
  const parsed = interpret(200, readFileSync(new URL("../fixtures/youthcenter.synthetic.json", import.meta.url), "utf8"));
  if (!parsed.ok) throw new Error("fixture");
  const regionMap = { "41171": "GG-ANYANG", "41173": "GG-ANYANG" };
  const raw = mapPolicy(parsed.records[0]!);
  const good = toCanonical(raw, "2026-12-07", regionMap)!;
  const now = { ...ctx, now: { date: "2026-12-15", time: "12:00" } };
  const of = (kind: string, p: ReturnType<typeof evaluatePolicy>) => p.conditions.find((c) => c.kind === kind)!;

  test("게시 불가 기록은 변환하지 않는다", () => {
    expect(toCanonical(mapPolicy(parsed.records[1]!), "2026-12-07")).toBeNull();
    expect([good.isMock, good.eligibility.completeness, good.sourceRefs[0]!.sourceId]).toEqual([false, "partial", "S01"]);
  });

  test("T-71 연령 40세도 미충족이 아니라 확인 필요", () => {
    const e = evaluatePolicy(u1({ age: f(40) }), good, now);
    expect([of("age", e).state, e.verdict]).toEqual(["needs_check", "needs_check"]);
  });
  test("T-72 연령 25세도 충족이 아니라 확인 필요", () => {
    expect(of("age", evaluatePolicy(u1(), good, now)).state).toBe("needs_check");
  });
  test("T-73 원문 연령을 L4 검수하면 40세는 미충족", () => {
    const reviewed = policySchema.parse({
      ...good,
      eligibility: { ...good.eligibility, required: [...good.eligibility.required.filter((n) => !("kind" in n && n.kind === "age")), age("a", 19, 34)] },
    });
    expect(evaluatePolicy(u1({ age: f(40) }), reviewed, now).verdict).toBe("ineligible");
  });
  test("T-74 지역 신호에 거주지가 없으면 확인 필요 + 다른 지역 접힌 목록", () => {
    const e = evaluatePolicy(u1({ residenceRegion: f("DAEGU") }), good, now);
    expect([of("region", e).state, e.verdict, e.group]).toEqual(["needs_check", "needs_check", "other_region"]);
  });
  test("T-75 지역 신호에 거주지가 있어도 A가 아니다", () => {
    expect(evaluatePolicy(u1(), good, now).group).not.toBe("A");
  });
  test("승인 전 코드 대응은 판정에 쓰지 않는다", () => {
    const e = evaluatePolicy(u1({ employmentStatus: f("working") }), good, now);
    expect(of("employment", e).state).toBe("needs_check");
    expect(leaves(good.eligibility.required).filter((c) => c.kind === "employment").every((c) => c.assumed)).toBe(true);
  });
});
