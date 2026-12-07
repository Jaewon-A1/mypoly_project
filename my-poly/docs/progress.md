# 개발 진행 상황

새 세션은 이 파일의 "지금 상태"부터 읽는다. 작업을 마칠 때마다 갱신한다. API 키, 개인정보, 민감정보는 적지 않는다.

## 지금 상태 (2026-12-07)

- **SDD 단계:** Plan. 시스템 설계와 UI/UX 설계 초안 작성 완료, **사용자 승인 대기**. 다음은 Tasks
- **코드:** 없음 (`src/`, `tests/` 비어 있음). 기술 스택은 후보 상태 (decisions의 TD-01~09)
- **디자인 방향:** D안 Warm Intelligence **승인 완료** (D-24). 기준: [docs/design/](design/README.md)
- **현재 승인된 작업:** 디자인 확정 반영 (구현, 스택 확정, 설치, 연동 제외)
- **검토 대기:** 기술 스택(TD-01~09), 시스템 설계 문서
- **다음:** 구현 전에 기술 스택 승인, `tasks.md` 작성
- **커밋:** Plan(`2f76b90`)까지 커밋됨. UI/UX 작업분은 커밋되지 않음. 커밋 제목은 "기술 스택 결정"이나 TD-01~09 확정 여부는 확인 전

## 완료

| 작업 | 산출물 | 검토 |
|---|---|---|
| 초기 폴더 구성, 원칙, 요구사항 | constitution, requirements | 커밋됨 |
| 데이터 출처·구조·매칭 명세 | data-sources, data-schema, matching-spec | 커밋됨 |
| AI 상담 명세와 의사결정 반영 | ai-counseling-spec 외 | 커밋됨 |
| 하네스 명세와 기본 구조 | harness-spec, rules, docs, evals | 커밋됨 |
| 기술 스택·아키텍처 설계 | plan, architecture, database-design, api-spec, ai-architecture, security-spec | 승인 대기 |
| UI/UX·디자인 시스템 설계 | ui-ux-spec, design-system, user-flow, wireframes | 디자인 방향 승인, 화면 명세 검토 중 |
| D안 시안 렌더링 검사 | docs/design/README | 대비 통과, 구현 시 수정 7건 기록 |

## 진행 중

- 없음

## 미완료

- Plan 승인, Tasks(`specs/tasks.md`)
- Hooks, 검증 스크립트, 자동 평가 실행기
- 온통청년 API 키 신청 (사용자 작업)

## 테스트·평가 결과

| 날짜 | 대상 | 결과 |
|---|---|---|
| 2026-12-07 | 자동 테스트, AI 평가 | **실행한 적 없음** (코드 없음) |

## 추가 검토 사항

- 명세의 Open Questions: requirements OQ, data-sources DQ, data-schema SQ, matching-spec MQ, ai-counseling AQ, harness HQ, plan PQ
- 2026-12-15 Next.js 보안 릴리스 예정: 설치 시 반영
- 공개 배포 전 검토: [ai-counseling-spec 10.2](../specs/ai-counseling-spec.md)
- 발견된 문제: [known-issues.md](known-issues.md)
