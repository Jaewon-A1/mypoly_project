// 로컬 Supabase를 127.0.0.1에만 열고 다루는 공통 코드. 사용: node scripts/db/local.ts start|stop|check
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { adminUrl, target } from "./target.ts";

export const NETWORK = "mypoly-local";
/** 지금 대상(MYPOLY_DB_TARGET)의 소유자 접속. 127.0.0.1에서만 열려 있어야 한다. */
export const ADMIN_URL = adminUrl();
export const READER = "mypoly_app";
export const supabaseEnv = { ...process.env, DO_NOT_TRACK: "1", SUPABASE_TELEMETRY_DISABLED: "1" };

const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8" }).trim();

/** 명령은 고정 문자열이다. */
export function run(command: string, env: NodeJS.ProcessEnv = supabaseEnv): void {
  const result = spawnSync(command, { shell: true, stdio: "inherit", env });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

/** 컨테이너가 연 호스트 주소 중 127.0.0.1이 아닌 것 */
export function exposedPorts(): string[] {
  const names = docker("ps", "--filter", "name=supabase_", "--format", "{{.Names}}").split("\n").filter(Boolean);
  return names.flatMap((name) =>
    docker("port", name).split("\n").filter((line) => line && !line.includes("-> 127.0.0.1:")).map((line) => `${name} ${line}`));
}

export const FIREWALL_RULE = "MyPoly local Supabase block";

/** Windows 인바운드 차단 규칙이 그 포트를 모두 덮는지 확인한다. 규칙 추가·삭제는 사용자가 한다. */
function blockedByFirewall(ports: number[]): boolean {
  if (process.platform !== "win32") return false;
  const query = `Get-NetFirewallRule -PolicyStore ActiveStore -DisplayName '${FIREWALL_RULE}' -ErrorAction SilentlyContinue | Where-Object { $_.Enabled -eq 'True' -and $_.Direction -eq 'Inbound' -and $_.Action -eq 'Block' -and $_.Profile -eq 'Any' } | Get-NetFirewallPortFilter | Where-Object Protocol -eq 'TCP' | ForEach-Object { $_.LocalPort }`;
  const ranges = spawnSync("powershell", ["-NoProfile", "-Command", query], { encoding: "utf8" }).stdout.split(/\s+/).filter(Boolean)
    .map((r) => r.split("-").map(Number));
  return ports.every((port) => ranges.some(([from, to = from]) => port >= from! && port <= to!));
}

export function assertNotExposed(): void {
  const open = exposedPorts();
  if (open.length === 0) {
    console.log("Supabase 포트는 모두 127.0.0.1에만 열림");
    return;
  }
  if (blockedByFirewall(open.map((line) => Number(line.split(":").at(-1))))) {
    console.log(`포트는 모든 주소에 열렸지만 방화벽 규칙 "${FIREWALL_RULE}"이 외부 접속을 차단`);
    return;
  }
  console.error(`외부에서 접속할 수 있는 포트가 있어 중단합니다. README의 "로컬 DB 보안"을 보고 방화벽 규칙을 추가하세요.
${open.join("\n")}`);
  spawnSync("npx supabase stop", { shell: true, stdio: "ignore", env: supabaseEnv });
  process.exit(1);
}

/** 스택을 켠다. args로 작업 폴더를 지정한다. 데이터는 지우지 않는다. */
export function startStack(args = ""): void {
  if (!docker("network", "ls", "--format", "{{.Name}}").split("\n").includes(NETWORK)) {
    docker("network", "create", "-o", "com.docker.network.bridge.host_binding_ipv4=127.0.0.1", NETWORK);
  }
  // 시작 안내에 로컬 키와 접속 문자열이 나오므로 출력하지 않는다.
  const result = spawnSync(`npx supabase start --network-id ${NETWORK} ${args}`, { shell: true, encoding: "utf8", env: supabaseEnv });
  if (result.status !== 0) {
    console.error(result.stderr);
    process.exit(result.status ?? 1);
  }
  assertNotExposed();
  console.log("로컬 Supabase 시작");
}

function start(): void {
  startStack();
  // 새 Migration만 적용한다. 기존 데이터는 남는다.
  run("npx supabase migration up --local");
}

/** PostgreSQL이 저장하는 SCRAM 검증값. 비밀번호 원문이 SQL 문과 로그에 남지 않게 한다. */
export function scramVerifier(password: string): string {
  const salt = randomBytes(16);
  const salted = pbkdf2Sync(password, salt, 4096, 32, "sha256");
  const key = (label: string) => createHmac("sha256", salted).update(label).digest();
  const stored = createHash("sha256").update(key("Client Key")).digest("base64");
  return `SCRAM-SHA-256$4096:${salt.toString("base64")}$${stored}:${key("Server Key").toString("base64")}`;
}

/** 읽기 전용 로그인 계정을 만들거나 비밀번호를 바꾸고 접속 문자열을 돌려준다. 파일에 저장하지 않는다. */
export async function readerUrl(): Promise<string> {
  const password = randomBytes(24).toString("hex");
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  try {
    const { rowCount } = await admin.query("select 1 from pg_roles where rolname = $1", [READER]);
    await admin.query(`${rowCount ? "alter" : "create"} role ${READER} login password '${scramVerifier(password)}'`);
    await admin.query(`grant mypoly_reader to ${READER}`);
  } finally {
    await admin.end();
  }
  return `postgresql://${READER}:${password}@127.0.0.1:${target.dbPort}/postgres`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const command = process.argv[2];
  if (command === "start") start();
  else if (command === "stop") run("npx supabase stop");
  else if (command === "check") {
    assertNotExposed();
  } else {
    console.error("사용: node scripts/db/local.ts start|stop|check");
    process.exit(1);
  }
}
