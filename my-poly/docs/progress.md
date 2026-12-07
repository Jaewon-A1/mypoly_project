# 개발 진행 상황

새 세션은 이 파일의 "지금 상태"부터 읽는다. 작업을 마칠 때마다 갱신한다. API 키, 개인정보, 민감정보는 적지 않는다.

## 지금 상태 (2026-12-07)

- **SDD 단계:** Implement. **Phase 3 + 사용성 개선(D-56~58) 완료, 사용자 화면 검토 대기** (커밋·푸시 안 함, D-60)
- **Phase 4:** 준비만 완료(D-61): [위기 대응 기준](../specs/crisis-response-spec.md), 상담 안전 설계, 평가 사례. **구현은 승인 전**
- **검증:** `npm run verify` 실행 항목 9개 통과. 단위 154, 통합 10, E2E 135(3개 폭). AC 연결 81/106, T 57/58
- **데이터:** 가상 데이터만. 문의 발송 전 ([inquiries](inquiries.md))
- **미검증:** 화면 낭독기·실제 기기·브라우저 확대, AI 평가(실행기 없음), V-37·38
- **결정 대기:** 화면 기준 이미지, Phase 3 커밋, CQ-1~5, Phase 4 착수
- **개발 서버:** 사용자 요청으로 3200 포트 실행 중이었음 (세션 종료 시 확인)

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

| Phase 3 화면 | `src/app`, `src/components`, `src/shared/find.ts` | 검토 대기 |

## 진행 중

- 없음

## 미완료

- Phase 4~5
- AI 평가, 접근성·화면 검증, V-37·38의 실제 차단, T-39
- 온통청년 이용 조건 서면 확인 (사용자 작업, YQ-1)

## 테스트·평가 결과

| 날짜 | 대상 | 결과 |
|---|---|---|
| 2026-12-07 | `node --test` (온통청년, 가상 응답) | 12건 통과, 0 실패 |
| 2026-12-07 | 실제 API 연결 | 5회 호출 (정상 4, 의도한 403 1) |
| 2026-12-07 | 타입 검사, AI 평가, `evals/` 자격 사례 | **실행 안 함** |
| 2026-12-07 | Phase 2 `npm run verify` | 타입, 단위 140, 통합 9, 비밀값, 개인정보(정적), 린트, 빌드, E2E 4, 의존성 통과. AI 평가·접근성 미실행 |
| 2026-12-07 | Phase 3 `npm run verify` | 타입, 단위 151, 통합 10, 비밀값, 개인정보(정적), 린트, 빌드, E2E 114, 의존성 통과. 접근성 수동·AI 평가 미실행 |
| 2026-12-07 | Phase 3 사용성 개선 `npm run verify` | 타입, 단위 154(평가 사례 형식 3 포함), 통합 10, 비밀값, 개인정보(저장소 사용 검사 확대), 린트, 빌드, E2E 135, 의존성 통과. 접근성 수동·AI 평가 미실행 |

## 추가 검토 사항

- 명세의 Open Questions: requirements OQ, data-sources DQ, data-schema SQ, matching-spec MQ, ai-counseling AQ, harness HQ, plan PQ
- 2026-12-15 Next.js 보안 릴리스 예정: 설치 시 반영
- 공개 배포 전 검토: [ai-counseling-spec 10.2](../specs/ai-counseling-spec.md)
- 발견된 문제: [known-issues.md](known-issues.md)
