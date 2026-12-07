// 검사 규칙과 Hook 스크립트. 여기의 키·번호는 모두 지어낸 값이다.
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { findPersonalData, findSecrets, readsEnvFile } from "../../scripts/checks/rules.ts";
import { parseServerEnv } from "../../src/shared/env.ts";

const root = resolve(import.meta.dirname, "../..");
const fakeOpenAiKey = ["sk", "proj", "a".repeat(30)].join("-");
const run = (hook: string, input: unknown) =>
  spawnSync(process.execPath, [join(root, ".claude/hooks", hook)], { input: JSON.stringify(input), encoding: "utf8" });

describe("검사 규칙", () => {
  test("비밀값 형식과 알려진 값을 찾고, 자리 표시는 통과", () => {
    expect(findSecrets(`const k = "${fakeOpenAiKey}"`)).toContain("OpenAI 형식 키");
    expect(findSecrets("value zzzz-known-value", ["zzzz-known-value"])).toContain("로컬 .env의 실제 값");
    expect(findSecrets("apiKeyNm=00000000-0000-0000-0000-000000000000\nYOUTH_POLICY_API_KEY=\n")).toEqual([]);
  });

  test("개인정보 형식", () => {
    expect(findPersonalData(["010", "1234", "5678"].join("-"))).toHaveLength(1);
    expect(findPersonalData("010-0000-0000 000000-0000000")).toEqual([]);
  });

  test(".env 읽기 명령만 막는다", () => {
    for (const c of ["cat .env.local", "type my-poly\\.env", "Get-Content .\\.env.local", "grep KEY .env", "cd x && head .env"]) {
      expect(readsEnvFile(c), c).toBe(true);
    }
    for (const c of ["cat .env.example", "node --env-file=.env.local scripts/youthcenter/probe.ts", "git check-ignore -v .env.local", "ls -a"]) {
      expect(readsEnvFile(c), c).toBe(false);
    }
  });

  test("환경변수 오류 메시지에 값이 없다", () => {
    expect(parseServerEnv({ YOUTH_POLICY_API_KEY: "" })).toEqual({ POLICY_REPOSITORY: "mock" });
    expect(() => parseServerEnv({ POLICY_REPOSITORY: "supabase-secret-value" })).toThrow(/^환경변수 설정 오류: POLICY_REPOSITORY$/);
  });
});

describe("Hook 스크립트", () => {
  test("pre-write: 비밀값과 .env 쓰기를 차단(2), 일반 쓰기는 통과(0)", () => {
    expect(run("pre-write.ts", { tool_input: { file_path: "C:/p/a.ts", content: fakeOpenAiKey } }).status).toBe(2);
    expect(run("pre-write.ts", { tool_input: { file_path: "C:/p/.env.local", content: "A=1" } }).status).toBe(2);
    expect(run("pre-write.ts", { tool_input: { file_path: "C:/p/a.ts", new_string: "const a = 1;" } }).status).toBe(0);
  });

  test("pre-shell: .env 읽기 차단", () => {
    expect(run("pre-shell.ts", { tool_input: { command: "cat .env.local" } }).status).toBe(2);
    expect(run("pre-shell.ts", { tool_input: { command: "npm run verify" } }).status).toBe(0);
  });

  test("해석할 수 없는 입력은 통과시키지 않는다", () => {
    const r = spawnSync(process.execPath, [join(root, ".claude/hooks/pre-write.ts")], { input: "not json", encoding: "utf8" });
    expect(r.status).toBe(2);
  });
});
