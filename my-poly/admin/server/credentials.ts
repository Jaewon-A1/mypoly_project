// 관리자 비밀번호 검증값과 감사 기록. 저장소·공개 서비스 밖(사용자 폴더)에만 둔다. 비밀번호 원문은 저장하지 않는다.
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { z } from "zod";

export const MIN_PASSWORD = 12;
const REPOSITORY = resolve(import.meta.dirname, "../../..");
const PARAMS = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const record = z.strictObject({ format: z.literal(1), salt: z.base64(), hash: z.base64() });

export function credentialPath(env: Record<string, string | undefined> = process.env): string {
  const base = env.LOCALAPPDATA ?? (env.HOME && join(env.HOME, ".local", "share"));
  const path = env.MYPOLY_ADMIN_AUTH_FILE ?? (base && join(base, "MyPoly", "admin", "auth.json"));
  if (!path || !isAbsolute(path)) throw new Error("관리자 인증 파일의 위치를 정할 수 없다");
  const from = relative(REPOSITORY, resolve(path));
  if (!from.startsWith("..") && !isAbsolute(from)) throw new Error("관리자 인증 파일은 저장소 밖에 둔다");
  return resolve(path);
}

const derive = (password: string, salt: Buffer) => new Promise<Buffer>((done, fail) =>
  scrypt(password.normalize("NFC"), salt, 32, PARAMS, (error, key) => (error ? fail(error) : done(key))));

export async function setPassword(path: string, password: string): Promise<void> {
  if ([...password].length < MIN_PASSWORD) throw new Error(`비밀번호는 ${MIN_PASSWORD}자 이상`);
  const salt = randomBytes(16);
  const text = JSON.stringify({ format: 1, salt: salt.toString("base64"), hash: (await derive(password, salt)).toString("base64") });
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.tmp`, text, { mode: 0o600 });
  renameSync(`${path}.tmp`, path);
}

/** 파일이 없거나 손상되면 던진다. */
export function readRecord(path: string): z.infer<typeof record> {
  return record.parse(JSON.parse(readFileSync(path, "utf8")));
}

export async function verifyPassword(path: string, password: string): Promise<boolean> {
  const stored = readRecord(path);
  const expected = Buffer.from(stored.hash, "base64");
  const actual = await derive(password, Buffer.from(stored.salt, "base64"));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export type AuditEvent = "login" | "login_failed" | "login_locked" | "logout" | "rejected_origin" | "rejected_csrf";

/** 시각과 사건 이름만 남긴다. 비밀번호·토큰·주소·요청 내용은 남기지 않는다. */
export const auditTo = (path: string) => (event: AuditEvent) =>
  appendFileSync(join(dirname(path), "audit.log"), `${JSON.stringify({ at: new Date().toISOString(), event })}\n`, { mode: 0o600 });
