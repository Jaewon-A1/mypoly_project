// 실제 서버를 거친 내부 API 확인 (Route Handler 연결). 가상 데이터만 응답한다.
import { expect, test } from "@playwright/test";

test("API-01~03이 서버에서 가상 정책으로 응답한다", async ({ request }) => {
  const list = await (await request.get("/api/policies?pageSize=5")).json();
  expect(list.items.every((i: { isMock: boolean }) => i.isMock)).toBe(true);

  const detail = await request.get(`/api/policies/${list.items[0].id}`);
  expect(detail.status()).toBe(200);
  expect((await request.get("/api/policies/none")).status()).toBe(404);

  const match = await request.post("/api/match", {
    data: { profile: { age: { status: "confirmed", origin: "form", value: 25 }, interests: ["jobs"] } },
  });
  expect(match.status()).toBe(200);
  expect(match.headers()["cache-control"]).toBe("no-store");
  expect((await match.json()).isMock).toBe(true);
  expect((await request.post("/api/match", { data: { profile: { name: "x" } } })).status()).toBe(400);
});
