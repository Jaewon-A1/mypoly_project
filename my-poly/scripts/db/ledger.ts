// 최신 이용 권한 기록(원장). DB·Git 밖의 JSON 파일이다 (specs/rights-ledger-spec.md, KI-56).
// 지금은 가상 데이터 시험에서만 쓴다. 실제 보관 경로와 운영 절차는 정하지 않았다.
import { createHash, randomUUID } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { z } from "zod";
import { PERMISSIONS } from "../../src/domain/model/source.ts";
import { findPersonalData, findSecrets } from "../checks/rules.ts";

const REPOSITORY = resolve(import.meta.dirname, "../../..");
const day = z.iso.date();
/** 근거 자료의 식별 이름이나 보관 위치. 답변·약관 원문은 여기에 넣지 않는다. */
const reference = z.string().min(1).max(200);
const role = z.string().regex(/^[a-z][a-z0-9-]{1,39}$/);

const permission = z.strictObject({
  status: z.enum(["allowed", "conflicting", "unconfirmed", "forbidden"]),
  basis: reference.nullable(),
  checkedOn: day.nullable(),
  changedOn: day.nullable(),
  revokedOn: day.nullable(),
}).refine((p) => p.status !== "allowed" || (p.basis !== null && p.checkedOn !== null && p.revokedOn === null), "allowed에는 근거·확인일이 필요하고 철회일이 없어야 함");

const deletion = z.strictObject({
  scope: z.enum(["all", "derived"]),
  dueBasis: z.enum(["immediate", "contract", "internal"]),
  requestedOn: day,
  dueOn: day,
  requestedByRole: role,
  /** 승인 전이면 둘 다 null. 승인 전에는 삭제하지 않고 출처를 끈 채로 둔다. */
  approvedByRole: role.nullable(),
  approvedOn: day.nullable(),
}).refine((d) => (d.approvedByRole === null) === (d.approvedOn === null), "승인자와 승인일은 함께");

const source = z.strictObject({
  id: z.string().min(1).max(40),
  enabled: z.boolean(),
  // 여섯 권한을 모두 적는다. 빠뜨린 것을 허용이나 불허로 추정하지 않는다.
  permissions: z.strictObject(Object.fromEntries(PERMISSIONS.map((p) => [p, permission])) as Record<(typeof PERMISSIONS)[number], typeof permission>),
  deletions: z.array(deletion),
});

export const ledgerSchema = z.strictObject({
  format: z.literal(1),
  revision: z.number().int().positive(),
  updatedOn: day,
  updatedByRole: role,
  sources: z.array(source),
}).refine((l) => new Set(l.sources.map((s) => s.id)).size === l.sources.length, "출처 ID 중복");

export type Ledger = z.infer<typeof ledgerSchema>;
export type LedgerSource = Ledger["sources"][number];

export class LedgerError extends Error {}

const digest = (ledger: Ledger) => createHash("sha256").update(JSON.stringify(ledger)).digest("hex");

/** 파일 내용. 해시는 손상·부분 쓰기를 알아내기 위한 것이며 고의 변조를 막지 않는다. */
export function serialize(input: Ledger): string {
  const ledger = ledgerSchema.parse(input);
  const text = `${JSON.stringify({ sha256: digest(ledger), ledger }, null, 2)}\n`;
  if (findSecrets(text).length || findPersonalData(text).length || /postgres(ql)?:\/\//i.test(text)) {
    throw new LedgerError("비밀값·접속 문자열·개인정보로 보이는 값은 기록할 수 없다");
  }
  return text;
}

function parse(text: string): Ledger {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new LedgerError("JSON이 아니거나 잘린 파일");
  }
  const file = z.strictObject({ sha256: z.string(), ledger: ledgerSchema }).safeParse(data);
  // 검증 오류 내용에는 파일의 값이 있을 수 있어 담지 않는다.
  if (!file.success) throw new LedgerError("형식이 맞지 않음");
  if (digest(file.data.ledger) !== file.data.sha256) throw new LedgerError("해시 불일치 (손상 또는 손으로 고침)");
  return file.data.ledger;
}

function outsideRepository(path: string): string {
  const full = resolve(path);
  const from = relative(REPOSITORY, full);
  if (!isAbsolute(path) || (!from.startsWith("..") && !isAbsolute(from))) throw new LedgerError("원장은 저장소 밖의 절대 경로에 둔다");
  return full;
}
const historyDir = (path: string) => join(dirname(path), `${basename(path)}.history`);
const revisions = (dir: string) => existsSync(dir) ? readdirSync(dir).flatMap((f) => /^r(\d+)\.json$/.exec(f)?.[1] ?? []).map(Number) : [];

/** 누락·손상·되돌림이면 던진다. 호출한 쪽은 공개를 허용하지 않는다. */
export function readLedger(path: string, backupPath?: string): Ledger {
  const full = outsideRepository(path);
  if (!existsSync(full)) throw new LedgerError("원장 파일이 없음");
  const ledger = parse(readFileSync(full, "utf8"));
  // 이력이나 별도 백업에 더 새 개정이 있으면 본파일이 옛것으로 바뀐 것이다.
  const known = [historyDir(full), ...(backupPath ? [historyDir(outsideRepository(backupPath))] : [])].flatMap(revisions);
  if (known.some((r) => r > ledger.revision)) throw new LedgerError("원장이 최신 개정보다 오래됨");
  return ledger;
}

/** 임시 파일에 다 쓴 뒤 이름을 바꾼다. 중간에 실패해도 이전 파일이 남는다. */
function replace(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    const file = openSync(temp, "wx", 0o600);
    try {
      writeFileSync(file, text);
      fsyncSync(file);
    } finally {
      closeSync(file);
    }
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}

/**
 * 다음 개정을 저장한다. 처음에는 revision 1, 이후에는 지금 파일 + 1이어야 한다.
 * 이력 파일은 덮어쓰지 않으므로 같은 개정을 두 번 저장할 수 없다. backupPath는 다른 디스크를 권장한다.
 */
export function writeLedger(path: string, next: Ledger, backupPath?: string): void {
  const full = outsideRepository(path);
  const current = existsSync(full) || revisions(historyDir(full)).length ? readLedger(path, backupPath).revision : 0;
  if (next.revision !== current + 1) throw new LedgerError(`개정 번호 충돌: 지금 ${current}, 저장하려는 값 ${next.revision}`);
  const text = serialize(next);
  const targets = [full, ...(backupPath ? [outsideRepository(backupPath)] : [])];
  mkdirSync(historyDir(full), { recursive: true });
  try {
    writeFileSync(join(historyDir(full), `r${next.revision}.json`), text, { flag: "wx", mode: 0o600 });
  } catch {
    throw new LedgerError("같은 개정이 이미 기록됨");
  }
  for (const target of targets) {
    replace(target, text);
    if (target !== full) replace(join(historyDir(target), `r${next.revision}.json`), text);
  }
}
