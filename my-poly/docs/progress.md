# 개발 진행 상황

새 세션은 이 파일의 "지금 상태"부터 읽는다. 작업을 마칠 때마다 갱신한다. API 키, 개인정보, 민감정보는 적지 않는다.

## 지금 상태 (2026-12-07)

**최신 (Implement Phase 1):** 개발 환경 구성과 TK-004 완료, 검토 대기. `npm run verify` 실행 항목 8개 통과, 단위 테스트 21건·E2E 2건. Hooks는 설정했으나 **실제 작동 미확인** (KI-17). 다음은 Phase 2 승인 ([tasks.md](../specs/tasks.md)). 아래 항목 중 이와 어긋나는 것은 이전 기록이다.

- **SDD 단계:** Plan. 시스템 설계와 UI/UX 설계 초안 작성 완료, **사용자 승인 대기**. 다음은 Tasks
- **기술 스택:** 후보 상태 (decisions의 TD-01~09)
- **디자인 방향:** D안 Warm Intelligence **승인 완료** (D-24). 기준: [docs/design/](design/README.md)
- **온통청년 API:** 연결 확인, 표본 분석 완료 ([분석](youth-policy-api-analysis.md)). 이용 조건 미해결
- **코드:** `scripts/`의 연결 확인·정규화 초안과 `tests/`만 있음 (`src/` 비어 있음)
- **현재 승인된 작업:** 대체 전략 설계와 명세 보완 (D-33~39), Mock 개발 준비
- **데이터 시나리오:** Plan B. 운영기관 **문의 전**
- **다음:** 기술 스택·설치 승인 → [tasks.md](../specs/tasks.md) I-0 (초안, 착수 전)
- **명세와 다른 코드:** KI-14, KI-15
- **보류:** 추가 API 호출, 대량 수집, DB 저장, 외부 AI 연동, 기술 스택 확정
- **대기:** 운영기관 답변 ([data-sources 5.3](../specs/data-sources.md#53-운영기관-문의-항목-답변-전까지-미확정), 사용자 문의 예정)
- **미실행:** 타입 검사, 매칭 엔진 평가, 구조화 평가 → I-0·I-1 작업에 반영
- **코드 보완 필요:** 모집 상태 예외 (KI-14)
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
- 온통청년 이용 조건 서면 확인 (사용자 작업, YQ-1)

## 테스트·평가 결과

| 날짜 | 대상 | 결과 |
|---|---|---|
| 2026-12-07 | `node --test` (온통청년, 가상 응답) | 12건 통과, 0 실패 |
| 2026-12-07 | 실제 API 연결 | 5회 호출 (정상 4, 의도한 403 1) |
| 2026-12-07 | 타입 검사, AI 평가, `evals/` 자격 사례 | **실행 안 함** |

## 추가 검토 사항

- 명세의 Open Questions: requirements OQ, data-sources DQ, data-schema SQ, matching-spec MQ, ai-counseling AQ, harness HQ, plan PQ
- 2026-12-15 Next.js 보안 릴리스 예정: 설치 시 반영
- 공개 배포 전 검토: [ai-counseling-spec 10.2](../specs/ai-counseling-spec.md)
- 발견된 문제: [known-issues.md](known-issues.md)
