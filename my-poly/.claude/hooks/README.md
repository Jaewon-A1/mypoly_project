# Hooks

**설정된 Hook이 없다.** 기술 스택 확정 후 `specs/harness-spec.md` 5.1에 따라 스크립트를 이 폴더에 둔다.

- 스크립트를 두는 것만으로는 실행되지 않는다. `.claude/settings.json`에 등록해야 하며, 등록은 사용자 승인 대상이다.
- 검사 로직은 가능하면 `scripts/`에 두고 Hook은 그것을 호출만 한다. CI와 사람도 같은 검사를 쓸 수 있다.
