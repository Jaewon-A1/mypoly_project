# 개발 진행 상황

새 세션은 이 파일의 "지금 상태"부터 읽는다. 작업을 마칠 때마다 갱신한다. API 키, 개인정보, 민감정보는 적지 않는다.

## 지금 상태 (2026-12-08)

- **커밋:** `bcbc347`까지 (푸시 안 함). 아래 변경은 **검토 대기, 커밋 안 함**
- **완료:** 원문 변경 기본 보류(D-98), 조회 병합(KI-62 해결), AI 구조화 Phase A(가상·Mock), 평가 실행기 ([phase-a-plan](../specs/phase-a-plan.md) 8절)
- **구조화 해 보기:** `npm run structure -- data/mock/documents/sample.json` 후 검수 도구에서 확인
- **미완료:** 실제 AI 모델 평가, 검증·독립 평가 세트, 사용자의 새 화면 수동 검토
- **열림:** KI-34·51·54·56(실제 데이터 전), KI-61, KI-64·65
- **사용자 행동 대기:** 검토, 방화벽 확인 결과, 기관 문의·전문가 요청 발송, 중위소득 고시 확인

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
| 2026-12-07 | Phase 5-1 로컬 Supabase `npm run test:supabase` | 75건 통과 |
| 2026-12-07 | Phase 5-1 `npm run verify` | 타입, 단위, 통합, PGlite, 비밀값, 개인정보, 린트, 빌드, E2E, 의존성 통과. 운영·실제 LLM·수동 접근성 미실행 |
| 2026-12-08 | `npm run test:supabase` | 88건 통과 |
| 2026-12-08 | `npm run test:e2e:db` | 174건 통과 (상담 시험 제외) |
| 2026-12-08 | KI-52 수정 후 `npm run test:supabase` | 115건 통과 |
| 2026-12-08 | 원장·관리자 골격 `npm run test:supabase` | 118건 통과 |
| 2026-12-08 | 같은 변경 `npm run verify` | **실패.** PGlite 단계(단독 재실행은 69건 통과), E2E 3건 시간 초과. 타입·단위·통합·린트·빌드·분리·의존성은 통과. 재실행은 PC 메모리 부족으로 중단 |
| 2026-12-08 | 같은 변경 `npm run test:e2e:db` | **실행 안 함** (메모리 부족) |
| 2026-12-08 | 동시 실행 제한 후 `verify` / `test:supabase` / `test:e2e:db` | 전 단계 통과 / 118건 / 174건 |
| 2026-12-08 | KI-58 `verify` / `test:supabase` / `test:e2e:db` | 전 단계 통과 / 147건 / 174건 |
| 2026-12-08 | 관리자 보완·분리 후 `verify` (`E2E_WORKERS=1`) | 전 단계 통과. 앞선 3회는 메모리 부족(여유 0.0~0.3GB) 시간 초과로 실패, 그중 1회는 `test:supabase`가 겹쳐 실행됨 |
| 2026-12-08 | `test:supabase` / `test:e2e:db` / `test:e2e:admin` (시험 DB) | 174 / 174 / 17 통과. `test:supabase`는 앞서 2회 풀 시험 실패 (KI-62) |
| 2026-12-08 | Phase A 후 `verify`(`E2E_WORKERS=1`) / `test:supabase` / `test:e2e:db` / `test:e2e:admin` | 전 단계 / 204 / 174 / 18 통과. 개발 DB에 Migration 2개 적용, 데이터 지문 동일 |

## 추가 검토 사항

- 명세의 Open Questions: requirements OQ, data-sources DQ, data-schema SQ, matching-spec MQ, ai-counseling AQ, harness HQ, plan PQ
- 2026-12-15 Next.js 보안 릴리스 예정: 설치 시 반영
- 공개 배포 전 검토: [ai-counseling-spec 10.2](../specs/ai-counseling-spec.md)
- 발견된 문제: [known-issues.md](known-issues.md)
