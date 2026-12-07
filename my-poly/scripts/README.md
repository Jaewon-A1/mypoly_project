# scripts

| 경로 | 내용 |
|---|---|
| `verify.ts` | `quick` / `full` 검증 실행 |
| `checks/` | 비밀값·개인정보·AC 추적 검사 (Hook도 사용) |
| `common/normalize.ts` | 출처 공통 정책 구조 (TK-101에서 `src/domain`으로 이동 예정) |
| `youthcenter/` | 온통청년 호출·변환. `probe.ts`는 **승인 없이 실행하지 않음** |

명령은 `package.json`의 `scripts`를 본다.
