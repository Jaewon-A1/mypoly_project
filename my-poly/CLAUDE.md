# MyPoly(마이폴리)

> 몰라서 놓치는 정책이 없도록.

## 프로젝트 개요

개인의 상황과 조건에 맞는 청년 정책을 추천하는 웹 서비스다. 선택형 입력(빠른 정책 찾기)과 자연어 AI 정책 상담을 MVP로 제공한다.

## 개발 방식: SDD(명세 주도 개발)

| 순서 | 단계 | 내용 | 산출물 |
|---|---|---|---|
| 1 | Constitution | 프로젝트 개발 원칙 정의 | `specs/constitution.md` |
| 2 | Specify | 서비스 요구사항 및 기능 명세 작성 | `specs/requirements.md` |
| 3 | Plan | 기술 스택 및 구현 계획 수립 | `specs/plan.md` |
| 4 | Tasks | 세부 개발 작업 분리 | `specs/tasks.md` |
| 5 | Implement | 명세 기반 기능 구현 | `src/` |
| 6 | Validate | 테스트 및 검증 | `tests/` |

- 명세를 먼저 작성하고, 사용자와 충분히 논의한 후 구현한다.
- 순서: 요구사항·명세 → 인수 기준·검증 방법 → 작업 분리 → 구현 → 독립 검증 → 수정 → 기록. 구현에 맞춰 명세를 나중에 쓰지 않는다. 바꿀 때는 이유를 먼저 적는다 (D-100).
- 명세에 없는 기능을 임의로 추가하지 않는다.
- 기술 스택을 임의로 확정하지 않는다.

## 개발 원칙 (Constitution)

모든 명세 작성과 구현은 아래 문서를 따른다. 이 파일을 포함한 다른 문서와 충돌하면 Constitution을 우선한다.

@specs/constitution.md

## 문서 참조 방법

새 세션이거나 작업을 이어갈 때는 `docs/progress.md`의 "지금 상태"를 먼저 읽는다. 모든 명세를 읽지 말고 작업에 해당하는 것을 고른다.

| 작업 | 읽을 문서 |
|---|---|
| 기능·화면 | `specs/requirements.md`의 해당 FR |
| 정책 데이터 수집 | `specs/data-sources.md`, `specs/data-schema.md`, `specs/data-source-fallback-spec.md` (권한 미확인은 불허) |
| 작업 목록 | `specs/tasks.md` |
| 매칭·추천 | `specs/matching-spec.md`, `specs/data-schema.md`, `specs/canonical-model.md`, 추적 `docs/traceability.md` |
| 정책 조건 구조화·검증·검수 | `specs/policy-processing-spec.md`, 검수 화면 설계 `specs/review-system-spec.md`, `docs/youth-policy-api-analysis.md` |
| AI 상담, 개인정보 | `specs/ai-counseling-spec.md`, 위기 대응 `specs/crisis-response-spec.md`, `safety-architecture.md`, `safety-evaluation.md` |
| Phase 5, 실제 연동, 출시 | `specs/phase5-plan.md`, `ai-integration-design.md`, `docs/release-checklist.md` |
| 구현 단계, 기술 스택 | `specs/plan.md` |
| 구조, DB, API, 보안 | `specs/architecture.md`, `database-design.md`(8절), `api-spec.md`, `security-spec.md`. DB 파일은 `supabase/` |
| AI 구현 구조 | `specs/ai-architecture.md`, 정책 구조화 `specs/ai-structuring-spec.md`·`specs/phase-a-plan.md`, 코드 `src/ingestion/structuring/`, 평가 `evals/structuring/` |
| 화면, 디자인 | `specs/ui-ux-spec.md`, `design-system.md`, `user-flow.md`, `wireframes.md`, 승인 시안 `docs/design/` |
| 작업 방식, 승인, 검증 | `specs/harness-spec.md` |
| AI 평가 | `evals/README.md`. `evals/crisis/validation.jsonl`·`independent.jsonl`은 위기 규칙을 고칠 때 열어 보지 않는다 |
| 지난 결정, 알려진 문제 | `docs/decisions.md`, `docs/known-issues.md` |

## 작업 절차와 한계 (Harness)

1. 관련 명세·결정 확인 → 범위와 인수 기준 확인 → 계획 → 구현 → 테스트 → 오류·명세 위반 확인 → 수정·재검증 → 기록 → 보고
2. 승인된 범위의 구현, 오류 수정, 테스트는 스스로 진행한다.
3. **승인 필요:** 요구사항 변경, 기술 스택·라이브러리, 개인정보 처리, DB 구조의 중대한 변경, 외부·유료 서비스, 보안·권한 설정(Hooks 포함), 데이터 삭제, 배포, 커밋·푸시
4. 같은 원인의 실패가 3회 수정 후에도 남거나 명세를 바꿔야 하면 중단하고 보고한다.
5. 실행하지 않았거나 실패한 테스트를 성공으로 보고하지 않는다. 테스트 삭제나 기준 완화로 통과시키지 않는다.
6. 문서 간 충돌은 임의로 해결하지 말고 `docs/known-issues.md`에 적고 보고한다.
7. 작업을 마치면 `docs/progress.md`를 갱신한다. 기록에 API 키, 개인정보, 민감정보를 넣지 않는다.

## 개발 및 협업 원칙

1. 모든 개발은 작성된 명세를 기준으로 진행한다.
2. 사용자와 논의하지 않은 주요 사항은 임의로 결정하지 않는다.
3. 중요한 의사결정과 변경 사항은 문서에 기록한다.
4. 개인정보 보호와 정책 정보의 정확성을 우선한다.
5. 정책 추천에는 공식 출처와 판단 근거를 제공한다.
6. 유지보수와 기능 확장이 용이하도록 설계한다.
7. 각 개발 단계가 완료되면 결과를 보고하고 사용자 확인을 받는다.

## 폴더 구성

| 경로 | 용도 |
|---|---|
| `specs/` | SDD 명세 문서 |
| `docs/` | 의사결정 기록, 참고 자료 등 보조 문서 |
| `src/` | 서비스 소스 코드 |
| `admin/` | 로컬 전용 검수 앱 (가상 데이터, 배포하지 않음). 사용법 `docs/admin-guide.md` |
| `data/` | 정책 데이터 (저장소의 이 폴더에는 개인정보 파일을 두지 않는다) |
| `tests/` | 테스트 코드 |
| `evals/` | AI 기능 평가 기준과 가상 데이터 |
| `scripts/` | 검증·자동화 스크립트 |
| `.claude/rules/` | 영역별 작업 규칙 |
| `.claude/hooks/` | 자동 검증 Hook 스크립트 (아직 없음) |

Claude Code는 이 폴더(`my-poly/`)에서 실행한다. 상위 폴더에서 실행하면 `.claude/settings.json`이 적용되지 않는다.

## 명령

```bash
npm run verify:quick   # 타입, 단위, 비밀값, 개인정보
npm run verify         # 위 + 린트, 빌드, E2E, 의존성
npm run dev:internal   # 가상 AI 상담을 켠 개발 서버 (기본 dev는 꺼짐)
node scripts/db/seed.ts  # supabase/seed.sql 다시 만들기
npm run test:db        # PGlite로 SQL 실제 실행 (Supabase 검증 아님, docs/db-verification.md)
npm run db:start       # 로컬 Supabase 시작 (노출 검사 포함. npx supabase start를 직접 쓰지 않음). 종료 db:stop
npm run dev:db         # DB 모드 개발 서버
npm run structure -- <가상 원문.json>  # 가상 원문을 검수 대기 초안으로 (Mock)
npm run eval:structuring  # 구조화 평가 (Mock은 AI 성능이 아님)
npm run dev:admin      # 검수 앱 (127.0.0.2:3300, 로그인 필요. 먼저 admin:set-password). 공개 서비스와 분리, src/에서 admin/을 가져오지 않음
npm run test:supabase  # 로컬 Supabase 검증 (시험 전용 DB. 개발 DB를 건드리지 않음)
npm run test:e2e:db    # DB 모드 브라우저 검증 (시험 전용 DB)
npm run test:e2e:admin # 검수 도구 업무 흐름 (시험 전용 DB)
npm run db:reset-dev -- delete-dev-data  # 개발 DB 삭제는 사용자 승인 뒤에만
```

## 보안

- 비밀값(API 키 등)은 `.env`에만 두고 커밋하지 않는다.
- `.env.example`에는 변수 이름만 기록한다.

## 현재 상태

Implement 단계. Phase 5-1(DB) 핵심 구현 완료. 로컬 검수 앱(`specs/review-system-spec.md`)의 검수 시스템을 구현(가상 데이터), 사용자 검토 대기. AI 상담은 서버에서 기본 꺼짐이며 KI-34와 전문가 검토 전에는 공개하지 않는다. 실제 데이터·외부 DB·실제 AI는 승인 전이다. 최신 상태는 `docs/progress.md`를 따른다.
