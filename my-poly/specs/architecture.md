# Plan: 시스템 아키텍처

> 상태: 초안 (사용자 승인 대기)
> 최종 수정: 2026-12-07
> 관련 문서: [plan.md](plan.md), [database-design.md](database-design.md), [api-spec.md](api-spec.md), [ai-architecture.md](ai-architecture.md), [security-spec.md](security-spec.md)

기술 이름은 [plan.md](plan.md)의 **후보**를 전제로 한다.

## 1. 구성도

```mermaid
flowchart LR
  subgraph Browser["브라우저"]
    UI["화면 (Next.js)"]
    Guard["위기 탐지·마스킹<br/>(공용 모듈)"]
    State["프로필 (탭 안에만 유지)"]
  end
  subgraph Server["Next.js 서버 (Vercel)"]
    API["Route Handlers"]
    Check["입력 검증·재마스킹·이용 제한"]
    Engine["매칭 엔진 (순수 함수)<br/>자격 · 맞춤도 · 분류 · 질문 선정"]
    AI["AI 상담 모듈"]
    Repo["정책 저장소 인터페이스"]
  end
  subgraph Data["데이터"]
    Mock[("Mock JSON")]
    DB[("Supabase PostgreSQL")]
  end
  subgraph Ext["외부"]
    OpenAI["OpenAI API"]
    Sources["온통청년 등 공식 API·파일"]
  end
  Ingest["수집 파이프라인 (별도 실행)"]

  UI --> Guard --> API
  UI --- State
  API --> Check --> Engine
  Check --> AI --> OpenAI
  AI --> Engine
  Engine --> Repo
  Repo --> Mock
  Repo --> DB
  Sources --> Ingest --> DB
```

## 2. 설계 원칙

| 원칙 | 내용 |
|---|---|
| 엔진 하나 | 두 탐색 방식은 같은 프로필과 같은 매칭 엔진을 쓴다 |
| 순수한 판정 | 엔진은 입력(프로필, 정책, 설정, 기준일)만으로 결과를 낸다. DB·네트워크·AI를 부르지 않는다 |
| 서버 무상태 | 프로필과 상담 내용은 브라우저에만 두고 요청마다 보낸다. 서버에는 이용 횟수만 남긴다 |
| 저장소 교체 | Mock과 Supabase가 같은 인터페이스를 구현한다 |
| 수집 분리 | 사용자 요청 중에는 외부 정책 API를 부르지 않는다 |
| 브라우저는 DB에 직접 접속하지 않음 | 모든 접근은 서버를 거친다 |

## 3. 코드 구조 (제안)

```text
src/
  app/                화면과 app/api/ Route Handlers
  components/         화면 구성 요소
  domain/             프로필, 정책 타입, 매칭 엔진, 질문 선정 (외부 의존 없음)
  shared/             브라우저·서버 공용: 입력 스키마, 마스킹, 위기·민감 표현 탐지, 연락처
  server/
    repositories/     mock, supabase
    ai/               클라이언트, 프롬프트, 출력 스키마, 검증
    guard/            이용 제한, 로그
  ingestion/          sources/<출처>/, normalize, dedupe, validate, load
data/mock/            가상 정책
```

의존 방향: `app → server → domain`. `domain`과 `shared`는 다른 층을 참조하지 않는다.

## 4. 구성 요소

### 4.1 Frontend

| 화면 | 역할 | 요구사항 | 구현 단계 |
|---|---|---|---|
| 메인 | 서비스 소개, 방식 선택 | FR-01, 10 | I-1 |
| 빠른 정책 찾기 | 선택형 입력, 관심 분야 | FR-02, 03 | I-1 |
| 추천 결과 | A~D, 근거, 확장 탐색 | FR-05, 09 | I-1 |
| 정책 상세 | 11개 항목, 조건별 결과, 신청 링크 | FR-06, 07 | I-1 |
| AI 정책 상담 | 서술, 동의, 질문 | FR-10, 11, 14 | I-3 |
| 상황 확인 | 요약, 수정, 충돌·민감정보 확인 | FR-12, 15 | I-3 |

### 4.2 Backend

| 모듈 | 역할 | 의존 |
|---|---|---|
| 입력 검증 | 스키마 검사, 길이·크기 제한 | shared |
| 개인정보 보호 | 서버 재마스킹, 민감 표현 제거 | shared |
| 정책 조회 | 게시 가능한 정책 읽기, 캐시 | repositories |
| 매칭 엔진 | 자격 검증, 맞춤도, 분류, 확장 탐색 | domain |
| AI 상담 | 분석, 질문 문장, 결과 요약, 출력 검증 | OpenAI, domain |
| 추가 질문 | 대상 선정(규칙), 문장(AI 또는 고정) | domain, ai |
| 결과 생성 | 정책별 근거(규칙), 요약(AI) 결합 | domain, ai |
| 사용량·오류 | 호출 상한, 토큰 기록, 내용 없는 로그 | guard |

### 4.3 외부 서비스

| 서비스 | 역할 | 없으면 |
|---|---|---|
| 온통청년 등 | 정책 원천 | Mock 또는 마지막 수집분 사용 |
| Supabase | 정책 DB, 사용량 카운터 | I-1은 불필요 |
| OpenAI | 이해·추출·질문·요약 | 빠른 정책 찾기는 정상 |
| Vercel | 호스팅 | 로컬 실행 가능 |

## 5. 데이터 흐름

### 5.1 빠른 정책 찾기

```mermaid
sequenceDiagram
  participant U as 브라우저
  participant S as 서버
  participant R as 저장소
  U->>U: 입력, 형식 검사
  U->>S: POST /api/match (프로필)
  S->>S: 검증
  S->>R: 정책 읽기 (캐시)
  S->>S: 자격 → 맞춤도 → 분류 → 확장
  S-->>U: 결과, 근거, 기준일
```

외부 LLM 호출이 없다.

### 5.2 AI 정책 상담

```mermaid
sequenceDiagram
  participant U as 브라우저
  participant S as 서버
  participant L as OpenAI
  U->>U: 서술 입력 (2,000자)
  U->>U: 분석 요청 → 위기 탐지, 필요하면 연락처 우선 표시
  U->>U: 처리 안내와 동의
  U->>U: 민감 표현 제거, 식별 정보 마스킹
  U->>S: POST /api/counsel/sessions (동의 여부만)
  U->>S: POST /api/counsel/analyze (가린 서술)
  S->>S: 상한 확인, 재마스킹
  S->>L: 구조화 출력 요청
  L-->>S: 추출 결과
  S->>S: 스키마·근거 검증
  S-->>U: 상황 요약
  U->>U: 확인·수정
  U->>S: POST /api/counsel/respond (확인한 프로필)
  S->>S: 매칭 (규칙)
  S->>L: 요약 + 질문 문장 (민감 제외)
  S-->>U: 결과 + 질문 1~2개
```

순서의 원본은 ai-counseling-spec 3절이다. 위기 탐지는 동의와 무관하게 브라우저에서 동작하며, 동의 전에는 서술이 브라우저를 벗어나지 않는다.

### 5.3 정책 데이터 수집

```mermaid
flowchart LR
  A["공식 API·파일"] --> B["출처별 수집 모듈"] --> C["전처리<br/>(개인정보 제거)"] --> D["정규화"] --> E["중복 판정"] --> F["검증"] --> G[("DB")] --> H["검색·매칭"]
  F -- 실패 --> I["보류 + 수집 기록"]
```

출처 모듈은 `fetch(가져오기)`와 `map(공통 구조 변환)`만 구현하고, 이후 단계는 공유한다. 한 출처의 실패가 다른 출처에 영향을 주지 않는다. 적재는 한 출처 단위로 성공하거나 되돌린다.

### 5.4 AI 기반 정책 조건 구조화 (도입 검토, 미구현)

5.3의 "정규화" 앞뒤에 선택 단계를 더한다. 상세는 [policy-processing-spec.md](policy-processing-spec.md).

```mermaid
flowchart LR
  A["수집"] --> B["규칙 전처리"] --> C["AI 추출<br/>(선택)"] --> D["근거 연결"] --> E["자동 검증"] --> F["검수 대기열"] --> G["정규화·저장"] --> H["매칭"]
```

| 모듈 | 위치 (제안) | 의존 |
|---|---|---|
| 추출기 | `ingestion/structuring/` | LLM 인터페이스. 상담 모듈과 키·한도 분리 |
| 검증기 | `ingestion/structuring/validate` | 규칙만 |
| 검수 적용 | `admin/` (미구현, review-system-spec) | 초안 → 게시 승인 |

매칭 엔진은 AI를 부르지 않고 저장된 조건과 검증 상태만 읽는다. 추출 실패 시 L1 데이터로 계속한다.

### 5.5 다중 출처와 권한 검증

온통청년에 종속되지 않는다. 출처별 Adapter, 출처 등록부(활성·권한), 수집·AI 전송·저장·노출 직전의 권한 검증을 둔다. 상세: [data-source-fallback-spec 4절](data-source-fallback-spec.md#4-다중-출처-구조)

| 모듈 (제안) | 역할 |
|---|---|
| `ingestion/sources/<ID>/` | Adapter (`fetch`, `map`) |
| `ingestion/registry` | 활성·권한 조회, 기본 불허 |
| `ingestion/gate` | 단계별 권한 검사 |

저장소 인터페이스는 노출 권한이 없는 출처의 정책을 돌려주지 않는다. Mock 저장소는 가상 출처 `MOCK`만 가진다.

## 6. 오류 대응

| 장애 | 감지 | 대응 | 사용자에게 |
|---|---|---|---|
| 정책 DB 조회 실패 | 예외, 타임아웃 | 캐시가 있으면 사용 | 없으면 오류와 재시도. "결과 없음" 금지 |
| 일부 출처 수집 실패 | 수집 기록 | 기존 데이터 유지, 확인일 갱신 안 함 | 기준일 표시, 30일 초과 시 확인 안내 |
| 수집 건수 급감 | 이전 대비 비율 | 적재 중단, 수동 확인 (임계값 제안 20%) | 영향 없음 |
| AI 오류·타임아웃 | 상태 코드, 제한 시간 | 1회 재시도 후 중단 | 입력 유지, 빠른 정책 찾기 안내 |
| AI 출력 검증 실패 | 스키마·근거 검사 | 버림, 규칙 문구 | 직접 입력 요청 |
| 호출 상한·예산 초과 | 카운터 | AI 중단 | 규칙 기반 결과 제공 |
| 마스킹·탐지 모듈 오류 | 예외 | **전송 중단** | 빠른 정책 찾기 안내 |
| 이용 제한 초과 | 카운터 | 429 | 잠시 후 재시도 안내 |

## 7. 확장 (I-5 이후)

임베딩 생성은 수집 파이프라인 끝에, 의미 검색은 저장소 인터페이스에 추가한다. 검색은 **후보를 찾는 데만** 쓰고 자격 판정은 같은 엔진이 한다.

## 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-12-07 | 초안 작성 |
