// RAC-07: 원장 파일의 형식, 손상·누락·되돌림 감지, 원자적 갱신 (임시 폴더, 가상 데이터).
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { ledgerSchema, readLedger, writeLedger } from "../../scripts/db/ledger.ts";
import { allowed, ledger, source } from "./ledger-fixture.ts";

let dir: string;
let path: string;
let backup: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "mypoly-ledger-"));
  path = join(dir, "main", "rights.json");
  backup = join(dir, "backup", "rights.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const one = (revision = 1) => ledger([source("MOCK-A", allowed)], revision);

test("RAC-07-1 저장하고 읽으면 같고, 개정마다 이력과 별도 백업이 남는다", () => {
  writeLedger(path, one(1), backup);
  writeLedger(path, one(2), backup);
  expect(readLedger(path, backup)).toEqual(one(2));
  expect(readLedger(backup)).toEqual(one(2));
  expect(readdirSync(`${path}.history`).sort()).toEqual(["r1.json", "r2.json"]);
  expect(readdirSync(join(dir, "main")).filter((f) => f.endsWith(".tmp"))).toEqual([]);
});

test("RAC-07-2 누락·잘림·손으로 고친 파일·형식 위반은 읽지 못한다", () => {
  expect(() => readLedger(path)).toThrow("없음");
  writeLedger(path, one());
  const good = readFileSync(path, "utf8");
  for (const [bad, message] of [
    [good.slice(0, good.length / 2), "잘린"],
    [good.replace('"enabled": true', '"enabled": false'), "해시"],
    [good.replace('"format": 1', '"format": 2'), "형식"],
  ] as const) {
    writeFileSync(path, bad);
    expect(() => readLedger(path), message).toThrow(message);
  }
});

test("RAC-07-3 옛 개정으로 바뀐 본파일은 이력·백업으로 알아낸다", () => {
  writeLedger(path, one(1), backup);
  const old = readFileSync(path, "utf8");
  writeLedger(path, one(2), backup);
  writeFileSync(path, old);
  expect(() => readLedger(path)).toThrow("오래됨");
  rmSync(`${path}.history`, { recursive: true });
  expect(() => readLedger(path, backup)).toThrow("오래됨");
});

test("RAC-07-4 읽은 개정이 아니면 저장을 거절하고 이전 파일이 남는다", () => {
  writeLedger(path, one(1));
  writeLedger(path, one(2));
  for (const revision of [1, 2, 4]) expect(() => writeLedger(path, one(revision))).toThrow("개정 번호 충돌");
  expect(readLedger(path).revision).toBe(2);
});

test("RAC-07-5 저장소 안, 상대 경로, 비밀값·접속 문자열·연락처는 거절한다", () => {
  for (const bad of ["rights.json", join(import.meta.dirname, "rights.json")]) {
    expect(() => writeLedger(bad, one())).toThrow("저장소 밖");
    expect(existsSync(join(import.meta.dirname, "rights.json"))).toBe(false);
  }
  const phone = ["010", "1234", "5678"].join("-");
  for (const basis of ["postgresql://u:p@127.0.0.1/db", `담당 ${phone}`, `sk-${"a".repeat(30)}`]) {
    expect(() => writeLedger(path, ledger([source("MOCK-A", { ...allowed, basis })]))).toThrow("기록할 수 없다");
  }
  expect(existsSync(path)).toBe(false);
});

test("RAC-07-6 여섯 권한이 모두 있어야 하고, allowed에는 근거·확인일이 필요하다", () => {
  const missing = structuredClone(one());
  delete (missing.sources[0]!.permissions as Record<string, unknown>).commercial;
  expect(ledgerSchema.safeParse(missing).success).toBe(false);
  for (const wrong of [{ ...allowed, basis: null }, { ...allowed, checkedOn: null }, { ...allowed, revokedOn: "2026-12-08" }]) {
    expect(ledgerSchema.safeParse(ledger([source("MOCK-A", wrong)])).success).toBe(false);
  }
});
