// 내부 API-01~03: 요청 → 저장소 → 엔진 → 응답. HTTP 서버 경로는 E2E가 확인한다.
import { describe, expect, test } from "vitest";
import { createMockAdapters, createMockRegistry } from "../../data/mock/index.ts";
import { getPolicy, listPolicies, matchPolicies, type ApiDeps } from "../../src/server/api.ts";
import { createMockRepository } from "../../src/server/repositories/mock.ts";
import { ctx, U1 } from "../helpers.ts";

const deps = (repository = createMockRepository(createMockAdapters(), createMockRegistry())): ApiDeps => ({
  repository, context: ctx, now: () => ctx.now,
});
const list = (query = "", d = deps()) => listPolicies(new Request(`http://test/api/policies${query}`), d);
const post = (body: unknown, d = deps()) =>
  matchPolicies(new Request("http://test/api/match", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }), d);

describe("API-01 목록", () => {
  test("가상 표시, 페이지, 필터. AC-05-12 거르기는 목록만 좁힌다", async () => {
    const all = await (await list("?pageSize=50")).json();
    expect(all.total).toBe(49);
    expect(all.items.every((i: { isMock: boolean; title: string }) => i.isMock && i.title.startsWith("[가상]"))).toBe(true);
    const housing = await (await list("?category=housing&regionCode=GG-ANYANG&status=open")).json();
    expect(housing.items.map((i: { id: string }) => i.id)).toEqual(["M08", "M14", "M34"]);
  });
  test("검색어는 제목·소개·혜택에서 찾고 40자를 넘으면 400", async () => {
    const found = await (await list(`?q=${encodeURIComponent("월세")}`)).json();
    expect(found.items.map((i: { id: string }) => i.id)).toEqual(["M08"]);
    expect((await (await list("?q=zzzz")).json()).total).toBe(0);
    expect((await list(`?q=${"a".repeat(41)}`)).status).toBe(400);
  });
  test("정의되지 않은 쿼리와 범위 밖 값은 400", async () => {
    for (const q of ["?name=x", "?pageSize=51", "?page=0", "?category=zzz"]) expect((await list(q)).status, q).toBe(400);
  });
});

describe("API-02 상세", () => {
  test("AC-06-1 AC-06-2 AC-06-4 항목이 모두 있고 없는 값은 null", async () => {
    const body = await (await getPolicy("M08", deps())).json();
    for (const key of ["title", "summary", "benefitText", "conditions", "apply", "applyMethod", "documents", "operatorName", "sourceUrl", "applyUrl", "verifiedAt", "contact", "verification", "recruit"]) {
      expect(body, key).toHaveProperty(key);
    }
    expect([body.applyUrl, body.contact]).toEqual([null, null]);
    expect(body.conditions[0]).toHaveProperty("originalText");
    expect([body.verifiedAt, body.verification.reviewStatus]).toEqual(["2026-12-01", "done"]);
  });
  test("EX-06-2 없는 정책은 404, 노출 권한 없는 정책도 404", async () => {
    expect((await getPolicy("nope", deps())).status).toBe(404);
    expect((await getPolicy("R01", deps())).status).toBe(404);
  });
});

describe("API-03 매칭", () => {
  test("A~D와 근거를 돌려주고 캐시하지 않는다", async () => {
    const res = await post({ profile: U1 });
    expect([res.status, res.headers.get("cache-control")]).toEqual([200, "no-store"]);
    const body = await res.json();
    expect(Object.keys(body.groups)).toEqual(["A", "B", "C", "D"]);
    expect(body.groups.A.length).toBeGreaterThan(0);
    expect([body.isMock, body.partial]).toEqual([true, false]);
    expect(body.questions.length).toBeGreaterThan(0);
    expect(body.questions.length).toBeLessThanOrEqual(2);
    expect(body.excluded).toBeUndefined();
    const withExcluded = await (await post({ profile: U1, include: ["excluded"], policyIds: ["M06", "M23"] })).json();
    expect([withExcluded.excluded.ineligible.length, withExcluded.excluded.closed.length]).toEqual([1, 1]);
  });

  test("검증 오류: 알 수 없는 필드 거부, 오류에 입력값을 담지 않는다", async () => {
    const secretish = "가상-식별값-12345";
    for (const body of [{ profile: { ...U1, name: secretish } }, { profile: { age: { status: "confirmed", value: secretish } } }, { profile: U1, extra: secretish }, "{not json"]) {
      const res = await post(body);
      const text = await res.text();
      expect(res.status).toBe(400);
      expect(text).toContain("VALIDATION_FAILED");
      expect(text).not.toContain(secretish);
    }
  });

  test("32KB를 넘으면 413", async () => {
    expect((await post(" ".repeat(33 * 1024))).status).toBe(413);
  });

  test("T-23 EX-04-2 조회 실패는 503 재시도 안내이며 빈 결과가 아니다", async () => {
    const broken = deps({ load: () => { throw new Error("db"); } });
    for (const res of [await post({ profile: U1 }, broken), await list("", broken), await getPolicy("M01", broken)]) {
      expect(res.status).toBe(503);
      const body = await res.json();
      expect([body.error.code, body.error.retryable]).toEqual(["DATA_UNAVAILABLE", true]);
      expect(body).not.toHaveProperty("groups");
    }
  });

  test("EX-04-3 일부 출처 실패는 partial", async () => {
    const adapters = createMockAdapters().map((a) => (a.id === "MOCK-B" ? { ...a, fetch: () => { throw new Error("down"); } } : a));
    const body = await (await post({ profile: U1 }, deps(createMockRepository(adapters, createMockRegistry())))).json();
    expect(body.partial).toBe(true);
  });
});
