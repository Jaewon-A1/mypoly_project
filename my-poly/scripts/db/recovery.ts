// DB와 원장(scripts/db/ledger.ts)을 맞춘다: 복구 뒤 재적용, 일관성 검사, 불일치 출처 차단.
// 소유자 접속으로 쓴다. 지금은 가상 데이터 시험에서만 호출한다 (docs/db-verification.md 3.1).
import type pg from "pg";
import { type Ledger, ledgerSchema, type LedgerSource } from "./ledger.ts";

const PUBLIC = ["collect", "store", "process", "publish"] as const;

/** 1단계: 모든 출처를 끈다. 공개 뷰와 저장 게이트가 켜진 출처만 인정하므로 아무것도 공개되지 않는다. */
export async function quarantine(db: pg.Client): Promise<void> {
  await db.query("update mypoly.sources set enabled = false where enabled");
}

/** 승인 전 삭제 의무가 있는 출처는 켜지 않는다. */
const mayEnable = (s: LedgerSource) => s.enabled && s.deletions.every((d) => d.approvedOn !== null);

async function transaction(db: pg.Client, work: () => Promise<void>) {
  await db.query("begin");
  try {
    await work();
    await db.query("commit");
  } catch (e) {
    await db.query("rollback");
    throw e;
  }
}

/** 2단계: 원장의 권한과 승인된 삭제를 한 트랜잭션에서 적용한다. 원장에 없는 출처는 열지 않는다. */
export async function applyLedger(db: pg.Client, input: Ledger): Promise<void> {
  const ledger = ledgerSchema.parse(input);
  await quarantine(db);
  await transaction(db, async () => {
    // 원장이 말하지 않는 권한은 미확인이다.
    await db.query("update mypoly.source_permissions set status = 'unconfirmed' where status = 'allowed'");
    for (const source of ledger.sources) {
      for (const [name, p] of Object.entries(source.permissions)) {
        await db.query(
          "update mypoly.source_permissions set status = $3, evidence = $4, checked_at = $5 where source_id = $1 and permission = $2",
          [source.id, name, p.status, p.basis, p.checkedOn]);
      }
      for (const d of source.deletions.filter((x) => x.approvedOn !== null)) {
        const { rows } = await db.query(
          `insert into mypoly.deletion_requests (source_id, scope, due_basis, requested_on, due_on, requested_by_role, approved_by_role, approved_on)
           values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
          [source.id, d.scope, d.dueBasis, d.requestedOn, d.dueOn, d.requestedByRole, d.approvedByRole, d.approvedOn]);
        await db.query("select mypoly.execute_deletion($1)", [rows[0].id]);
      }
    }
    for (const source of ledger.sources.filter(mayEnable)) {
      await db.query("update mypoly.sources set enabled = true where id = $1", [source.id]);
    }
  });
}

export type Mismatch = { sourceId: string; reason: "not_in_ledger" | "enabled" | "permission" | "not_deleted" };

/** DB가 원장보다 더 열려 있거나 권한 값이 다른 곳. DB가 더 닫혀 있는 것(꺼진 출처)은 문제로 보지 않는다. */
export async function checkConsistency(db: pg.Client, input: Ledger): Promise<Mismatch[]> {
  const ledger = ledgerSchema.parse(input);
  const known = new Map(ledger.sources.map((s) => [s.id, s]));
  const found: Mismatch[] = [];
  const sources = (await db.query("select id, enabled from mypoly.sources order by id")).rows as { id: string; enabled: boolean }[];
  const permissions = (await db.query("select source_id, permission, status from mypoly.source_permissions")).rows as
    { source_id: string; permission: keyof LedgerSource["permissions"]; status: string }[];
  const stored = new Set((await db.query("select distinct source_id from mypoly.policies")).rows.map((r) => r.source_id as string));
  for (const { id, enabled } of sources) {
    const expected = known.get(id);
    if (!expected) {
      if (enabled) found.push({ sourceId: id, reason: "not_in_ledger" });
      continue;
    }
    if (enabled && !mayEnable(expected)) found.push({ sourceId: id, reason: "enabled" });
    if (permissions.some((p) => p.source_id === id && p.status !== expected.permissions[p.permission].status)
      || PUBLIC.some((name) => expected.permissions[name].status === "allowed" && !permissions.some((p) => p.source_id === id && p.permission === name))) {
      found.push({ sourceId: id, reason: "permission" });
    }
    if (stored.has(id) && expected.deletions.length) found.push({ sourceId: id, reason: "not_deleted" });
  }
  return found;
}

/** 불일치 출처를 끈다. 닫는 방향으로만 바꾼다. 원장을 읽지 못하면 quarantine을 호출한다. */
export async function blockMismatched(db: pg.Client, input: Ledger): Promise<Mismatch[]> {
  const found = await checkConsistency(db, input);
  if (found.length) await db.query("update mypoly.sources set enabled = false where id = any($1)", [found.map((m) => m.sourceId)]);
  return found;
}
