// RAC-09: 지금의 DB에서 확인할 수 있는 게시 관문. 초안·게시 승인 장치는 아직 없다 (review-system-spec 7절).
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, test } from "vitest";
import { count, freshDb } from "./pglite.ts";

let db: PGlite;
beforeAll(async () => {
  db = await freshDb({ seed: true });
});
afterAll(() => db.close());

test("RAC-09-1 게시 상태를 정하지 않고 넣은 정책은 보류이며 보이지 않는다", async () => {
  await db.exec(`insert into mypoly.policies (id, source_id, external_id, data_origin, title, apply_period_type, source_url, collected_at, verified_at)
    values ('NEW1', 'MOCK-A', 'NEW1', 'mock', '[가상] 새 정책', 'always', 'https://example.invalid/new', '2026-12-08', '2026-12-08')`);
  expect(await count(db, "mypoly.policies where id = 'NEW1' and publish_state = 'held'")).toBe(1);
  expect(await count(db, "mypoly.published_policies where id = 'NEW1'")).toBe(0);
});

test("RAC-09-2 검수 완료로 바꿔도 보류는 풀리지 않는다", async () => {
  await db.exec("update mypoly.policies set review_status = 'done' where id = 'NEW1'");
  expect(await count(db, "mypoly.published_policies where id = 'NEW1'")).toBe(0);
});
