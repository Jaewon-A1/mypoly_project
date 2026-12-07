// PreToolUse(Bash|PowerShell): .env 파일을 읽거나 옮기는 명령을 막는다. 모든 우회를 막지는 못한다.
import { readsEnvFile } from "../../scripts/checks/rules.ts";
import { block, readInput } from "./lib.ts";

try {
  const command = (await readInput()).tool_input?.command ?? "";
  if (readsEnvFile(command)) block("차단: .env 파일 내용은 읽거나 옮기지 않습니다.");
} catch (e) {
  block(`차단: 명령 검사를 실행하지 못했습니다 (${e instanceof Error ? e.name : "오류"}).`);
}
