// 비밀값·개인정보 검사 규칙. 검사 스크립트와 Hook이 함께 쓴다. 완전한 탐지를 보장하지 않는다.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SECRET_PATTERNS: [string, RegExp][] = [
  ["OpenAI 형식 키", /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/],
  ["Supabase 비밀 키", /\bsb_secret_[A-Za-z0-9_-]{10,}/],
  ["GitHub 토큰", /\bgh[pousr]_[A-Za-z0-9]{30,}/],
  ["JWT", /\beyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/],
  ["개인 키", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  // 영(0)으로만 된 자리 표시 값은 제외
  ["요청 URL의 인증키", /(?:apiKeyNm|openApiVlak|serviceKey|crtfcKey|authKey)=(?!0{8})[A-Za-z0-9%+/_-]{16,}/],
  ["환경변수에 값 직접 기입", /\b[A-Z0-9_]*(?:API_KEY|SECRET_KEY|SERVICE_KEY)\s*=\s*["']?[A-Za-z0-9+/_-]{16,}/],
];

/** .env* 파일의 실제 값 (예시 파일 제외). 값은 비교에만 쓰고 출력하지 않는다. */
export function localSecretValues(root: string): string[] {
  const values: string[] = [];
  for (const name of [".env", ".env.local", ".env.development.local", ".env.production.local"]) {
    const path = join(root, name);
    if (!existsSync(path)) continue;
    for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
      const m = /^\s*(?:export\s+)?[A-Za-z0-9_]*(?:KEY|SECRET|TOKEN|PASSWORD|SALT)[A-Za-z0-9_]*\s*=\s*(.+?)\s*$/.exec(line);
      const value = m?.[1]?.replace(/^["']|["']$/g, "");
      if (value && value.length >= 8) values.push(value);
    }
  }
  return values;
}

export function findSecrets(content: string, knownValues: string[] = []): string[] {
  const found = SECRET_PATTERNS.filter(([, re]) => re.test(content)).map(([name]) => name);
  if (knownValues.some((v) => content.includes(v) || content.includes(encodeURIComponent(v)))) {
    found.push("로컬 .env의 실제 값");
  }
  return found;
}

export function findPersonalData(content: string): string[] {
  const found: string[] = [];
  if (/(?<!\d)(?!000000-0000000)\d{6}-[1-4]\d{6}(?!\d)/.test(content)) found.push("주민등록번호 형식");
  if (/(?<!\d)01[016789]-(?!0000-0000)\d{3,4}-\d{4}(?!\d)/.test(content)) found.push("휴대전화 번호 형식");
  return found;
}

/** 셸 명령이 .env 파일 내용을 읽거나 옮기려는지. `node --env-file=`은 값을 출력하지 않으므로 허용. */
export function readsEnvFile(command: string): boolean {
  const target = /(?:^|[\s"'=/\\<])\.env(?!\.example)(?:\.[A-Za-z]+)*(?=$|[\s"';|&>)])/;
  const reader = /(?:^|[;&|(]\s*|\s)(?:cat|type|more|less|head|tail|grep|rg|awk|sed|cp|copy|mv|move|xxd|od|strings|source|Get-Content|gc|Select-String|Copy-Item|Move-Item)\s/i;
  return command.split(/\r?\n|&&|\|\||;/).some((part) => target.test(part) && (reader.test(part) || /<\s*\S*\.env/.test(part)));
}
