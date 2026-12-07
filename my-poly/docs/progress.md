# 개발 진행 상황

새 세션은 이 파일의 "지금 상태"부터 읽는다. 작업을 마칠 때마다 갱신한다. API 키, 개인정보, 민감정보는 적지 않는다.

## 지금 상태 (2026-12-07)

- **SDD 단계:** Implement. Phase 2 커밋 `6938f67`(사용자 커밋). 체크포인트 재검증 통과(단위 140, 통합 9, AC 54/106, T 57/58). **Phase 3 착수** (D-55)
- **Phase 2 미구현·미검증:** AI 평가, 접근성·화면, V-37·38 실제 차단, T-39, API 이용 제한(KI-24), 공식 중위소득·지역 코드(KI-25)
- **Phase 2:** TK-101~108, 117, 118. 표준 데이터 구조([canonical-model](../specs/canonical-model.md)), 가상 정책, 매칭 엔진, 내부 API-01~03
- **검증:** `npm run verify` 실행 항목 9개 통과. 단위 140, 통합 9, E2E 4. AC 연결 54/106, T 57/58 ([traceability](traceability.md))
- **화면:** 자리 화면뿐 (Phase 3 미승인)
- **데이터:** 가상 데이터만. 실제 출처는 전부 불허·비활성. 문의 초안 작성, **발송 전** ([inquiries](inquiries.md))
- **결정 대기:** 소득 구간의 월·세전 기준, 온통청년 코드 대응, 맞춤도 설정값, 빠른 찾기 추가 질문(OQ-6), Phase 3 착수
- **알려진 문제:** [known-issues.md](known-issues.md)
- **보류:** 실제 API 호출·수집·저장, DB, 외부 AI, 배포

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
| Phase 1 마무리 (Hooks 확인) | 커밋 `a287e68` | 완료 |
| Phase 2 데이터·매칭 | `src/domain`, `src/ingestion`, `src/server`, `data/mock` | 검토 대기 |

## 진행 중

- 없음

## 미완료

- Phase 3~5
- AI 평가, 접근성·화면 검증, V-37·38의 실제 차단, T-39
- 온통청년 이용 조건 서면 확인 (사용자 작업, YQ-1)

## 테스트·평가 결과

| 날짜 | 대상 | 결과 |
|---|---|---|
| 2026-12-07 | `node --test` (온통청년, 가상 응답) | 12건 통과, 0 실패 |
| 2026-12-07 | 실제 API 연결 | 5회 호출 (정상 4, 의도한 403 1) |
| 2026-12-07 | 타입 검사, AI 평가, `evals/` 자격 사례 | **실행 안 함** |
| 2026-12-07 | Phase 2 `npm run verify` | 타입, 단위 140, 통합 9, 비밀값, 개인정보(정적), 린트, 빌드, E2E 4, 의존성 통과. AI 평가·접근성 미실행 |

## 추가 검토 사항

- 명세의 Open Questions: requirements OQ, data-sources DQ, data-schema SQ, matching-spec MQ, ai-counseling AQ, harness HQ, plan PQ
- 2026-12-15 Next.js 보안 릴리스 예정: 설치 시 반영
- 공개 배포 전 검토: [ai-counseling-spec 10.2](../specs/ai-counseling-spec.md)
- 발견된 문제: [known-issues.md](known-issues.md)
