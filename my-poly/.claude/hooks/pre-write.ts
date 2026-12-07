// PreToolUse(Write|Edit): 비밀값·개인정보 형식이 든 쓰기와 .env 파일 쓰기를 막는다.
import { resolve } from "node:path";
import { findPersonalData, findSecrets, localSecretValues } from "../../scripts/checks/rules.ts";
import { block, readInput } from "./lib.ts";

try {
  const input = (await readInput()).tool_input ?? {};
  const file = (input.file_path ?? "").replaceAll("\\", "/");
  if (/\/\.env(?!\.example)(\.[A-Za-z]+)*$/.test(file)) block("차단: .env 파일은 사용자가 직접 관리합니다.");
  const content = `${input.content ?? ""}\n${input.new_string ?? ""}`;
  const root = resolve(import.meta.dirname, "../..");
  // 검사 규칙 자체와 그 테스트는 패턴 예시를 담으므로 실제 값만 확인한다.
  const isRuleFile = /scripts\/checks\/rules\.ts$|tests\/checks\//.test(file);
  const known = localSecretValues(root);
  const found = isRuleFile
    ? findSecrets(content, known).filter((k) => k === "로컬 .env의 실제 값")
    : [...findSecrets(content, known), ...findPersonalData(content)];
  if (found.length) block(`차단: ${[...new Set(found)].join(", ")}이(가) 포함되어 있습니다. 값을 제거하세요.`);
} catch (e) {
  // 검사를 못 하면 통과시키지 않는다.
  block(`차단: 쓰기 검사를 실행하지 못했습니다 (${e instanceof Error ? e.name : "오류"}).`);
}
