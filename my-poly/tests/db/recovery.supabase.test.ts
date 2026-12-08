// RAC-08: 백업 뒤의 권한 철회·삭제가 복구로 되살아나는 문제, 재적용, 불일치 차단 (가상 데이터). `npm run test:supabase`
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { type Ledger, readLedger, writeLedger } from "../../scripts/db/ledger.ts";
import { applyLedger, blockMismatched, checkConsistency, quarantine } from "../../scripts/db/recovery.ts";
import { type Clone, cloneDatabase, dumpOf } from "./clone.ts";
import { allowed, deletion, ledger, revoked, source } from "./ledger-fixture.ts";

let backup: Buffer;
let restored: Clone;
let db: pg.Client;
const dir = mkdtempSync(join(tmpdir(), "mypoly-recovery-"));
// 백업 뒤에 MOCK-B의 권한이 철회되어 삭제하기로 했다는 최신 원장
const latest = ledger([source("MOCK-A", allowed), source("MOCK-B", revoked, { deletions: [deletion] })]);

const published = async () => Object.fromEntries((await db.query("select source_id, count(*)::int as n from mypoly.published_policies group by 1")).rows.map((r) => [r.source_id, r.n]));
const stored = async (id: string) => (await db.query("select count(*)::int as n from mypoly.policies where source_id = $1", [id])).rows[0].n as number;

beforeAll(() => {
  backup = dumpOf("postgres");
});
beforeEach(async () => {
  await restored?.close();
  restored = await cloneDatabase("mypoly_recovery_check", backup);
  db = await restored.connect();
});
afterAll(async () => {
  await restored?.close();
  rmSync(dir, { recursive: true, force: true });
});

test("RAC-08-1 복구 직후에는 백업 시점의 공개 상태가 되살아나므로 먼저 차단한다", async () => {
  expect((await published())["MOCK-B"]).toBeGreaterThan(0);
  expect(await checkConsistency(db, latest)).toContainEqual({ sourceId: "MOCK-B", reason: "not_deleted" });
  await quarantine(db);
  expect(await published()).toEqual({});
});

test("RAC-08-2 파일의 원장을 적용하면 철회 출처는 삭제되고 허용 출처만 공개된다", async () => {
  const path = join(dir, "apply.json");
  writeLedger(path, latest);
  const before = (await published())["MOCK-A"];
  await applyLedger(db, readLedger(path));
  expect(await published()).toEqual({ "MOCK-A": before });
  expect(await stored("MOCK-B")).toBe(0);
  expect((await checkConsistency(db, latest)).filter((m) => m.sourceId === "MOCK-A" || m.sourceId === "MOCK-B")).toEqual([]);
});

test("RAC-08-3 원장이 없거나 손상되면 차단 상태로 남는다", async () => {
  const path = join(dir, "broken.json");
  await quarantine(db);
  expect(() => readLedger(path)).toThrow();
  writeFileSync(path, "{");
  expect(() => readLedger(path)).toThrow();
  expect(await published()).toEqual({});
});

test("RAC-08-4 빈 원장이나 승인 전 삭제 의무는 공개하지 않는다", async () => {
  await applyLedger(db, ledger([]));
  expect(await published()).toEqual({});
  const pending = { ...deletion, approvedByRole: null, approvedOn: null };
  const count = await stored("MOCK-B");
  await applyLedger(db, ledger([source("MOCK-B", revoked, { enabled: true, deletions: [pending] })]));
  expect(await published()).toEqual({});
  expect(await stored("MOCK-B")).toBe(count);
});

test("RAC-08-5 DB가 원장보다 열려 있으면 그 출처만 끈다", async () => {
  await applyLedger(db, latest);
  const narrowed: Ledger = ledger([source("MOCK-A", { ...allowed, status: "unconfirmed" }, { enabled: true }), latest.sources[1]!]);
  expect(await blockMismatched(db, narrowed)).toContainEqual({ sourceId: "MOCK-A", reason: "permission" });
  expect(await published()).toEqual({});
});

test("RAC-08-6 적용이 중간에 실패하면 전부 되돌리고 차단 상태로 남는다", async () => {
  // 철회하지 않은 출처의 삭제는 DB가 거절한다.
  const wrong = ledger([source("MOCK-A", allowed, { deletions: [deletion] })]);
  const count = await stored("MOCK-A");
  await expect(applyLedger(db, wrong)).rejects.toThrow("not revoked");
  expect(await published()).toEqual({});
  expect(await stored("MOCK-A")).toBe(count);
});
