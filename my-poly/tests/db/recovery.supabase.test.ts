// 백업 뒤의 권한 철회·삭제가 복구로 되살아나는 문제와 재적용 절차 (가상 데이터). `npm run test:supabase`
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { applyLedger, type Ledger, quarantine, unexpectedlyPublished } from "../../scripts/db/recovery.ts";
import { type Clone, cloneDatabase, dumpOf } from "./clone.ts";

let backup: Buffer;
let restored: Clone;
let db: pg.Client;
const allowed = { status: "allowed", evidence: "가상 근거", checkedAt: "2026-12-08" } as const;
const all = { collect: allowed, store: allowed, process: allowed, publish: allowed };
// 백업 뒤에 MOCK-B의 수집·저장이 철회되어 삭제했다는 최신 상태
const latest: Ledger = {
  confirmedOn: "2026-12-08",
  sources: [
    { id: "MOCK-A", enabled: true, permissions: all },
    {
      id: "MOCK-B", enabled: false,
      permissions: { collect: { status: "forbidden" }, store: { status: "forbidden" }, process: { status: "forbidden" }, publish: { status: "forbidden" } },
      deletions: [{ scope: "all", dueBasis: "immediate", requestedOn: "2026-12-08", dueOn: "2026-12-08", requestedByRole: "rights-test", approvedByRole: "approver-test", approvedOn: "2026-12-08" }],
    },
  ],
};

const published = async () => Object.fromEntries((await db.query("select source_id, count(*)::int as n from mypoly.published_policies group by 1")).rows.map((r) => [r.source_id, r.n]));
const stored = async (source: string) => (await db.query("select count(*)::int as n from mypoly.policies where source_id = $1", [source])).rows[0].n as number;

beforeAll(() => {
  backup = dumpOf("postgres");
});
beforeEach(async () => {
  await restored?.close();
  restored = await cloneDatabase("mypoly_recovery_check", backup);
  db = await restored.connect();
});
afterAll(() => restored?.close());

test("복구 직후에는 백업 시점의 공개 상태가 되살아난다 (그래서 먼저 차단한다)", async () => {
  expect((await published())["MOCK-B"]).toBeGreaterThan(0);
  expect(await unexpectedlyPublished(db, latest)).toContain("MOCK-B");
  await quarantine(db);
  expect(await published()).toEqual({});
});

test("원장을 적용하면 철회 출처는 삭제되고, 원장이 허용한 출처만 다시 공개된다", async () => {
  const before = (await published())["MOCK-A"];
  await applyLedger(db, latest);
  expect(await published()).toEqual({ "MOCK-A": before });
  expect(await stored("MOCK-B")).toBe(0);
  expect(await unexpectedlyPublished(db, latest)).toEqual([]);
});

test("최신 상태를 모르면(원장이 비면) 아무것도 공개하지 않는다", async () => {
  await applyLedger(db, { confirmedOn: "2026-12-08", sources: [] });
  expect(await published()).toEqual({});
});

test("원장에 없는 권한은 허용으로 남지 않는다", async () => {
  await applyLedger(db, { confirmedOn: "2026-12-08", sources: [{ id: "MOCK-A", enabled: true, permissions: { collect: allowed, store: allowed, process: allowed } }] });
  expect(await published()).toEqual({});
});

test("적용이 중간에 실패하면 전부 되돌리고 차단 상태로 남는다", async () => {
  // 철회하지 않은 출처의 삭제 요청은 DB가 거절한다.
  const wrong: Ledger = { confirmedOn: "2026-12-08", sources: [{ id: "MOCK-A", enabled: true, permissions: all, deletions: latest.sources[1]!.deletions }] };
  const count = await stored("MOCK-A");
  await expect(applyLedger(db, wrong)).rejects.toThrow("not revoked");
  expect(await published()).toEqual({});
  expect(await stored("MOCK-A")).toBe(count);
});
