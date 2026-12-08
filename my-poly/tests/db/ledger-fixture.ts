// [가상] 원장 시험 데이터
import type { Ledger, LedgerSource } from "../../scripts/db/ledger.ts";
import { PERMISSIONS } from "../../src/domain/model/source.ts";

type Permission = LedgerSource["permissions"]["collect"];
export const allowed: Permission = { status: "allowed", basis: "가상 근거 MOCK-DOC-1", checkedOn: "2026-12-08", changedOn: "2026-12-08", revokedOn: null };
export const revoked: Permission = { status: "forbidden", basis: "가상 철회 통지 MOCK-DOC-2", checkedOn: "2026-12-08", changedOn: "2026-12-08", revokedOn: "2026-12-08" };

export const source = (id: string, permission: Permission, extra: Partial<LedgerSource> = {}): LedgerSource => ({
  id, enabled: permission.status === "allowed",
  permissions: Object.fromEntries(PERMISSIONS.map((p) => [p, permission])) as LedgerSource["permissions"],
  deletions: [], ...extra,
});
export const deletion: LedgerSource["deletions"][number] = {
  scope: "all", dueBasis: "immediate", requestedOn: "2026-12-08", dueOn: "2026-12-08",
  requestedByRole: "rights-test", approvedByRole: "approver-test", approvedOn: "2026-12-08",
};
export const ledger = (sources: LedgerSource[], revision = 1): Ledger =>
  ({ format: 1, revision, updatedOn: "2026-12-08", updatedByRole: "rights-test", sources });
