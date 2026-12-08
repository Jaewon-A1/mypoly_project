# Plan: 기술 스택 및 구현 계획

> 상태: **기본 스택 승인** (TD-01·02·05·07, D-43). DB·AI·임베딩·배포는 미확정
> 승인·설치: TypeScript 6.0.3, Next.js 16.5.0, React 19.3.1, Tailwind CSS 4.3.5, Zod 4.6.7, Vitest 5.1.2, Playwright 1.65.2, ESLint 10.16.0, Node 26, Claude Code Hooks. Prettier·gitleaks·GitHub Actions는 승인 목록에 없어 도입하지 않음
> 구현 순서는 [tasks.md](tasks.md)의 Phase 1~5
> 최종 수정: 2026-12-07 / 버전·가격 확인일: 2026-12-07
> 상세: [architecture.md](architecture.md), [database-design.md](database-design.md), [api-spec.md](api-spec.md), [ai-architecture.md](ai-architecture.md), [security-spec.md](security-spec.md), [harness-spec.md](harness-spec.md)

## 1. 전제 및 제약

| 항목 | 내용 |
|---|---|
| 요구사항 | [requirements.md](requirements.md) MVP(Phase 1) |
| 원칙 | 빠른 정책 찾기는 LLM 없이 동작, 자격 판정은 규칙, 사용자 정보 비저장 |
| 팀 | 소규모를 가정 (미확인, PQ-1) |
| 개발 | VS Code, Claude Code, Windows 11 (로컬 Node 26.14.0 확인) |
| 미정 | 상업성, 월 예산 — 요금제와 데이터 이용 가능 범위를 좌우함 |

## 2. 기술 스택 후보

| 영역 | 추천 | 선정 이유 | 단점·주의 | 대안 | 단계 |
|---|---|---|---|---|---|
| 언어 | TypeScript **6.0.x** | 엔진·API·화면이 타입 공유 | 최신 7.x는 typescript-eslint 지원 범위 밖 | 7 + 6 병행 설치 | MVP |
| 런타임 | Node 26 LTS | 로컬·Vercel 기본값과 일치 | 버전을 `engines`에 고정 | Node 24 LTS | MVP |
| 웹 | Next.js 16 (App Router) | 화면과 API를 한 저장소에서 | `next lint` 제거. 2026-12-15 보안 릴리스 예정 → 반영 | Remix 계열, Vite+별도 API | MVP |
| 스타일 | Tailwind CSS 4 | 반응형을 빠르게 | 접근성은 별도로 챙겨야 함 | CSS Modules | MVP |
| API | Route Handlers | 별도 서버 불필요 | 긴 작업에 부적합 | 별도 백엔드 | MVP |
| 검증 | Zod 4 | 입력·AI 출력·데이터를 같은 스키마로 | 라이브러리 1개 추가 | Valibot | MVP |
| DB | Supabase (PostgreSQL, 서울) | 관리형, pgvector 확장 가능 | 무료는 비활성 시 정지·자동 백업 없음 | Neon, 자체 Postgres | I-2 |
| LLM | OpenAI API | 구조화 출력 | 국외 처리, 비용 | 다른 제공사 (모듈로 교체 가능하게) | I-3 |
| 단위·통합 | Vitest | 빠름 | async 서버 컴포넌트 미지원 → E2E로 | Jest | MVP |
| E2E | Playwright | 모바일·PC 화면 검증 | 실행 시간 | Cypress | MVP |
| 품질 | ESLint + Prettier | Next 공식 설정 | ESLint 10 일부 플러그인 peer 경고 가능 | Biome | MVP |
| 비밀값 검사 | gitleaks | 비공개 저장소에서 직접 실행 | 보안 패치만 유지 | 후속 도구 Betterleaks | MVP |
| 버전·CI | Git, GitHub Actions | 검사와 수집 예약 | 예약은 지연·누락 가능 | | MVP |
| 배포 | Vercel (서울 `icn1`) | Next 지원, Preview 환경 | **Hobby는 개인·비상업만** | Cloudflare, 국내 클라우드 | MVP 말 |
| 벡터·임베딩 | pgvector, OpenAI Embedding | 의미 검색 | MVP 불필요 | | I-5 |

도입하지 않는 것: AI 에이전트 프레임워크, 다중 에이전트, ORM(초기), 전역 상태 라이브러리, 인증.

정확한 패키지 버전은 승인 후 설치할 때 잠금 파일로 고정한다.

### 호환성 요약

- supabase-js는 Node 22 이상, Vitest 5는 22.12 이상, ESLint 10은 20.19 이상 → Node 26에서 충족
- Vercel 함수 기본 리전은 미국(`iad1`)이므로 `icn1`로 바꾼다.
- Supabase는 새 테이블이 Data API에 자동 노출되지 않는 방향으로 바뀌었다. 마이그레이션에 권한(GRANT)과 RLS를 함께 쓴다. 문서 간 설명이 달라 프로젝트 생성 후 확인한다.
- Supabase 키는 `sb_publishable_` / `sb_secret_` 방식을 쓴다.

## 3. 시스템 구조

[architecture.md](architecture.md). 단일 Next.js 앱, 외부 의존 없는 매칭 엔진, 교체 가능한 저장소, 별도 실행하는 수집 작업.

## 4. 데이터 모델

[database-design.md](database-design.md). 사용자 데이터 테이블이 없다.

## 5. 정책 데이터 수집과 갱신

흐름은 architecture 5.3, 규칙은 data-schema와 data-sources 9절을 따른다.

| 시점 | 방식 |
|---|---|
| I-1 | `data/mock/`의 가상 정책. 이름은 `[가상]`으로 시작, 화면에 "예시 데이터" 표시 |
| I-2 초기 | 로컬에서 수집 명령을 수동 실행 |
| I-2 이후 | GitHub Actions 예약 실행(하루 1회) |

- **Mock 분리:** Mock은 파일에만 두고 DB에 넣지 않는다. Production은 Mock 저장소 설정이면 빌드를 실패시킨다.
- **키가 없을 때:** 온통청년 모듈은 문서상의 필드로 만든 가상 응답으로 개발하고, "미검증"으로 표시한다. 실제 응답을 받기 전에는 형식·제한을 확정하지 않는다.
- **위험:** 해외 서버(GitHub Actions)에서 국내 공공 API 호출이 되는지 미확인. 안 되면 국내에서 실행하는 방식으로 바꾼다.

## 6. 추천 로직

[matching-spec.md](matching-spec.md). 정책 수천 건 규모를 가정해 게시 정책을 메모리에 캐시하고 전부 평가한다. SQL로 미리 걸러 대체 요건(재직·재학 등)을 놓치지 않기 위해서다. 규모·속도는 I-2에서 측정한다.

## 7. 보안 및 개인정보

[security-spec.md](security-spec.md)

## 8. 테스트 전략

[harness-spec.md 11절](harness-spec.md#11-기술-스택-기반-검증-계획-plan-승인-후-적용)

## 9. 운영과 비용

### 환경

| 환경 | 데이터 | 키 | AI |
|---|---|---|---|
| 로컬 | Mock 또는 개발 DB | `.env.local` | 가짜 응답 기본 |
| Preview | 개발용 Supabase | 개발 전용 | 낮은 한도의 별도 프로젝트 |
| Production | 운영 Supabase | 운영 전용 | 별도 프로젝트, 월 한도 |

Preview에서 운영 DB에 접속하지 않는다.

### 예상 월 비용 (확인한 정가 기준, 세금·초과분 제외)

| 항목 | 비상업 시험 | 상업 또는 안정 운영 |
|---|---|---|
| Vercel | Hobby $0 | Pro $20 |
| Supabase | Free $0 (2개 프로젝트, 500MB) | Pro $25부터 |
| GitHub Actions | 무료 한도 내 | 무료 한도 내(예상) |
| OpenAI | 사용량 | 사용량 |

**AI 비용 추정 (가정치):** `gpt-6-luna`(입력 $0.10, 출력 $0.50 / 100만 토큰), 상담당 입력 1.5만·출력 4천 토큰이면 약 $0.004, 상한 8회를 채운 3.2만·8천이면 약 $0.007. 상담 1,000건에 약 $4~7. 토큰 수는 측정 전 가정이며, 모델이 바뀌면 달라진다.

### 비용·장애 관리

| 항목 | 방식 |
|---|---|
| 호출 상한 | 상담당 8회, 서비스 일일 한도, OpenAI 프로젝트 하드 한도 |
| 토큰 | 입력 2,000자, 출력 길이 제한, 요약 대상 5건 |
| 요청 제한 | Vercel WAF(Hobby는 규칙 1개) + 일일 제한은 DB 카운터 |
| 시간 제한 | AI 20초, 재시도 1회 |
| AI 장애 | 빠른 정책 찾기 유지, 규칙 문구 |
| 수집 장애 | 마지막 검증 데이터와 기준일 표시 |
| 백업 | 검수·직접 등록 데이터는 Git에 보관. 수집 데이터는 재수집 가능 |
| 이용 증가 | 정책 응답 캐시, 호출 지표 확인, 한도 도달 시 AI부터 제한 |

## 10. 마일스톤

requirements의 Phase 1~3(제품 범위)과 헷갈리지 않도록 **구현 단계는 I-n**으로 부른다. 요청의 Phase 1~5가 I-1~5다. I-1~4가 제품 Phase 1(MVP)을 완성한다.

| 단계 | 내용 | 주요 요구사항 | 완료 조건 |
|---|---|---|---|
| I-0 | 프로젝트 생성, 검사 도구, `verify` 명령, 비밀값 검사 Hook, CI | NFR-12 | 빈 프로젝트에서 검증이 통과·실패를 정확히 냄 |
| I-1 | Mock 기반 화면, 매칭 엔진, 확장 탐색 | FR-01~07, 09 | matching-spec T-01~25, 평가 E-05·E-13 통과, 모바일·PC E2E |
| I-2 | Supabase, 온통청년 수집, 중복·검증 | NFR-05, 10, 11 | 이용 조건 확인, 실제 응답 검증, 수집 실패 시험, RLS 확인 |
| I-3 | AI 상담: 마스킹, 동의, 분석, 확인, 위기 안내, 민감정보, 요약 | FR-10~15 | AT 시나리오, E-01~03·07~12 통과, 연락처 확인 |
| I-4 | 정형·비정형 통합, 충돌, 추가 질문 | FR-08, 12 | T-31~39, E-06 |
| 공개 전 | 법적 검토, 이용 조건, 접근성, 보안 점검 | LR-1~5 | **전부 확인되기 전에는 공개하지 않음** |
| I-5 | 임베딩, 의미 검색, RAG, Tool Calling, 에이전트 | 제품 Phase 3 | 필요성 검증 후 별도 명세 |

**데이터 분석 반영 (2026-12-07):** I-1의 매칭 엔진은 검증 수준·모집 상태 예외([policy-processing-spec.md](policy-processing-spec.md))를 포함한다. I-2 전에 운영기관 답변과 표본 분석이 필요하다. AI 조건 구조화는 이용 조건 확인 후 I-2와 I-3 사이의 선택 단계로 검토한다.

## 11. 위험과 대응

| ID | 위험 | 대응 |
|---|---|---|
| R-01 | 온통청년 이용 조건 충돌, 키 미승인 | 서면 문의, Mock·직접 등록으로 선개발, 정부24 등 대체 |
| R-02 | 실제 데이터가 명세 가정과 다름 | 키를 받으면 I-2 전에 표본 점검 |
| R-03 | 검수 인력이 없어 "조건 충족"이 거의 없음 | 검수 범위·담당 결정 (SQ-1), 기준은 완화하지 않음 |
| R-04 | 마스킹·위기·민감 표현 탐지 누락 | 평가 사례 확충, 전문가 검토, 한계 고지, 연락처 상시 표시 |
| R-05 | 한국어 추출 품질 부족 | 모델을 환경변수로 교체 가능하게, 평가로 선택 |
| R-06 | 개인정보 국외 이전 요건 | 법적 검토 전 공개 금지. 동의 없이는 전송 안 함 |
| R-07 | AI 비용 급증·남용 | 상한, 하드 한도, 요청 제한 |
| R-08 | 무료 요금제 제약(비상업, 일시정지, 백업 없음) | 공개 전 요금제 재결정 |
| R-09 | 빠른 버전 변화 | 잠금 파일, 업데이트는 검증 통과 후 |
| R-10 | 해외에서 국내 공공 API 접속 불가 | 국내 실행으로 전환 |

## 12. Open Questions

| ID | 질문 | 권장안 |
|---|---|---|
| PQ-1 | 개발·운영 인원과 목표 일정은? | 알려주면 Tasks에 반영 |
| PQ-2 | 2절 기술 스택을 승인하는가? | 승인 후 `decisions.md`에 확정 |
| PQ-3 | 비상업인가? (DQ-1) | 먼저 결정 |
| PQ-4 | 월 예산 상한은? | AI 하드 한도 $10부터 (제안) |
| PQ-5 | (해결, D-87) 검수 데이터 관리 방식 | 로컬 전용 검수 앱. 공개 서비스에는 관리자 화면 없음 |
| PQ-6 | 저장소는 공개인가 비공개인가? | 비공개. 공개 시 GitHub 비밀값 검사 가능 |

## 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-12-07 | 초안 작성 |
