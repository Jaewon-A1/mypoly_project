# 개발 진행 상황

새 세션은 이 파일의 "지금 상태"부터 읽는다. 작업을 마칠 때마다 갱신한다. API 키, 개인정보, 민감정보는 적지 않는다.

## 지금 상태 (2026-12-07)

- **SDD 단계:** Specify. 명세 초안 작성 완료, 사용자 검토 중. 다음은 Plan
- **코드:** 없음 (`src/`, `tests/` 비어 있음). 기술 스택 미정
- **현재 승인된 작업:** 하네스 운영 명세와 기본 구조 설계 (문서 작업만)
- **커밋:** Specify 확장과 하네스 작업분이 커밋되지 않음

## 완료

| 작업 | 산출물 | 검토 |
|---|---|---|
| 초기 폴더 구성, 원칙, 요구사항 | constitution, requirements | 커밋됨 |
| 데이터 출처·구조·매칭 명세 | data-sources, data-schema, matching-spec | 검토 대기 |
| AI 상담 명세와 의사결정 반영 | ai-counseling-spec 외 | 검토 대기 |
| 하네스 명세와 기본 구조 | harness-spec, rules, docs, evals | 검토 대기 |

## 진행 중

- 없음

## 미완료

- Plan(`specs/plan.md`), Tasks(`specs/tasks.md`)
- Hooks, 검증 스크립트, 자동 평가 실행기
- 온통청년 API 키 신청 (사용자 작업)

## 테스트·평가 결과

| 날짜 | 대상 | 결과 |
|---|---|---|
| 2026-12-07 | 자동 테스트, AI 평가 | **실행한 적 없음** (코드 없음) |

## 추가 검토 사항

- 명세의 Open Questions: requirements OQ, data-sources DQ, data-schema SQ, matching-spec MQ, ai-counseling AQ, harness HQ
- 공개 배포 전 검토: [ai-counseling-spec 10.2](../specs/ai-counseling-spec.md)
- 발견된 문제: [known-issues.md](known-issues.md)
