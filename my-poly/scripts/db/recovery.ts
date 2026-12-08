// 백업을 복구한 DB에 최신 이용 권한과 삭제를 다시 적용한다 (docs/db-verification.md 3.1).
// 소유자 접속으로 쓰며, 서비스가 이 DB를 읽기 전에 실행한다. 지금은 가상 데이터 시험에서만 호출한다.
import type pg from "pg";
import { z } from "zod";
import { PERMISSIONS } from "../../src/domain/model/source.ts";

const day = z.iso.date();
const permission = z.strictObject({
  status: z.enum(["allowed", "conflicting", "unconfirmed", "forbidden"]),
  evidence: z.string().nullable().default(null),
  checkedAt: day.nullable().default(null),
});

/** DB 밖에 보관하는 최신 상태. 백업에 들어 있는 값은 믿지 않는다. */
export const ledgerSchema = z.strictObject({
  confirmedOn: day,
  sources: z.array(z.strictObject({
    id: z.string().min(1),
    enabled: z.boolean(),
    permissions: z.partialRecord(z.enum(PERMISSIONS), permission),
    deletions: z.array(z.strictObject({
      scope: z.enum(["all", "derived"]),
      dueBasis: z.enum(["immediate", "contract", "internal"]),
      requestedOn: day, dueOn: day,
      requestedByRole: z.string().min(1), approvedByRole: z.string().min(1), approvedOn: day,
    })).default([]),
  })),
});
export type Ledger = z.input<typeof ledgerSchema>;

/** 1단계: 모든 출처를 끈다. 공개 뷰와 저장 게이트가 켜진 출처만 인정하므로 아무것도 공개되지 않는다. */
export async function quarantine(db: pg.Client): Promise<void> {
  await db.query("update mypoly.sources set enabled = false where enabled");
}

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

/** 2단계: 원장의 권한과 삭제를 한 트랜잭션에서 적용한다. 원장에 없는 출처·권한은 열지 않는다. */
export async function applyLedger(db: pg.Client, input: Ledger): Promise<void> {
  const ledger = ledgerSchema.parse(input);
  await quarantine(db);
  await transaction(db, async () => {
    // 원장이 말하지 않는 권한은 미확인이다.
    await db.query("update mypoly.source_permissions set status = 'unconfirmed' where status = 'allowed'");
    for (const source of ledger.sources) {
      for (const [name, p] of Object.entries(source.permissions)) {
        await db.query(
          `update mypoly.source_permissions set status = $3, evidence = $4, checked_at = $5 where source_id = $1 and permission = $2`,
          [source.id, name, p.status, p.evidence, p.checkedAt]);
      }
      for (const d of source.deletions) {
        const { rows } = await db.query(
          `insert into mypoly.deletion_requests (source_id, scope, due_basis, requested_on, due_on, requested_by_role, approved_by_role, approved_on)
           values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
          [source.id, d.scope, d.dueBasis, d.requestedOn, d.dueOn, d.requestedByRole, d.approvedByRole, d.approvedOn]);
        await db.query("select mypoly.execute_deletion($1)", [rows[0].id]);
      }
    }
    for (const source of ledger.sources.filter((s) => s.enabled)) {
      await db.query("update mypoly.sources set enabled = true where id = $1", [source.id]);
    }
  });
}

/** 3단계: 공개 중인 정책의 출처가 원장상 켜짐 + 네 권한 허용인지 확인한다. 어긋난 출처를 돌려준다. */
export async function unexpectedlyPublished(db: pg.Client, input: Ledger): Promise<string[]> {
  const ledger = ledgerSchema.parse(input);
  const open = new Set(ledger.sources
    .filter((s) => s.enabled && (["collect", "store", "process", "publish"] as const).every((p) => s.permissions[p]?.status === "allowed"))
    .map((s) => s.id));
  const { rows } = await db.query("select distinct source_id from mypoly.published_policies");
  return rows.map((r) => r.source_id as string).filter((id) => !open.has(id));
}
