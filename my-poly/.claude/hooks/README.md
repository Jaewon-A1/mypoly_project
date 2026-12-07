# Hooks

`.claude/settings.json`에 등록되어 있다. **`my-poly/`에서 Claude Code를 시작해야 적용된다.**

| 파일 | 이벤트 |
|---|---|
| `pre-write.ts` | PreToolUse (Write, Edit) |
| `pre-shell.ts` | PreToolUse (Bash, PowerShell) |
| `post-write.ts` | PostToolUse (Write, Edit) |
| `stop.ts` | Stop |

적용 확인: 새 세션에서 `/hooks`로 목록을 보고, 가짜 키(`sk-proj-` 뒤에 문자 30개)가 든 파일 쓰기를 요청해 차단되는지 확인한다.

이 검사는 흔한 실수를 막는 보조 장치이며 보안 경계가 아니다.
