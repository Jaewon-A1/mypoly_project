# Plan: API 설계

> 상태: 초안 (사용자 승인 대기)
> 최종 수정: 2026-12-07
> 관련 문서: [architecture.md](architecture.md), [security-spec.md](security-spec.md)

## 1. 공통

| 항목 | 규칙 |
|---|---|
| 형식 | JSON, UTF-8, 경로 접두사 `/api` |
| 인증 | MVP는 로그인 없음. AI 상담은 상담 ID(이용 횟수 제어용, 인증 아님) |
| 검증 | 모든 요청을 스키마로 검증. 정의되지 않은 필드는 거부. 본문 크기 제한 32KB (제안) |
| 개인 정보 | 프로필은 POST 본문으로만. URL·쿼리에 넣지 않음 |
| 캐시 | 개인화 응답은 `no-store`. 정책 목록·상세는 짧은 캐시 허용 |
| 로그 | 경로, 상태 코드, 소요 시간, 오류 코드만 |

### 오류 응답

```json
{ "error": { "code": "VALIDATION_FAILED", "message": "나이를 숫자로 입력해 주세요.", "fields": ["age"], "retryable": false } }
```

| HTTP | code | 의미 |
|---|---|---|
| 400 | VALIDATION_FAILED | 형식 오류 |
| 403 | CONSENT_REQUIRED | 동의 없음·안내 버전 불일치 |
| 403 | SESSION_EXPIRED | 상담 ID 만료 |
| 404 | NOT_FOUND | 정책 없음 |
| 413 | TOO_LONG | 길이·크기 초과 |
| 429 | RATE_LIMITED / AI_LIMIT_REACHED | 이용 제한, 상담 상한 |
| 502 | AI_UNAVAILABLE / AI_INVALID_OUTPUT | AI 실패 |
| 503 | DATA_UNAVAILABLE | 정책 조회 실패 |

오류 메시지에 입력값, 키, 내부 구조를 담지 않는다.

## 2. 공통 타입

**구현 기준(D-47):** 프로필·정책 타입은 [canonical-model.md](canonical-model.md)와 `src/domain/model/`이 원본이다. 아래는 초안 당시의 요약이며 `employment`·`region`·`education`은 여러 필드로 나뉘었고 `status`에 `not_applicable`이 추가되었다. `group`에는 `other_region`(D-41)이 있고, API-03 응답은 `otherRegion`, `excluded.lowRelevance`, `expansion.items`·`fieldsToCheck`·`shortage`, `isMock`을 포함한다. `questions`는 OQ-6 결정 전까지 빈 배열이다.

```ts
type Field<T> = { value?: T; status: "confirmed"|"unconfirmed"|"conflict"|"unknown"|"skipped";
                  origin?: "form"|"text"|"answer"|"edit"; precision?: "exact"|"approx"|"range" };

type Profile = {
  age?: Field<number>; region?: Field<{ sido: string; sigungu?: string }>;
  employment?: Field<string>; personalIncome?: Field<Range>; householdIncome?: Field<Range>;
  household?: Field<object>; education?: Field<string>; housing?: Field<string>;
  residenceMonths?: Field<number>;
  interests: string[]; goals: string[]; inferredNeeds: string[]; plannedChanges: string[];
  sensitive: Record<string, Field<boolean>>;   // 서버 매칭 전용, AI로 전송 금지
};

type Evaluation = {
  policyId: string; verdict: "eligible"|"needs_check"|"ineligible";
  group: "A"|"B"|"C"|"D"|"excluded"; recruitStatus: "upcoming"|"open"|"always"|"closed"|"unknown";
  conditions: { kind: string; state: "met"|"unmet"|"needs_check"|"none"; originalText?: string }[];
  fit?: { score: number; parts: object; skipped: string[] };
  reasons: string[]; expandedBy?: string;
};
```

`status`가 `confirmed`인 값만 자격 판정에 쓴다.

## 3. 내부 API

| # | 메서드·경로 | 기능 | 외부 LLM | 단계 |
|---|---|---|---|---|
| API-01 | GET `/api/policies` | 목록 | 없음 | I-1 |
| API-02 | GET `/api/policies/{id}` | 상세 | 없음 | I-1 |
| API-03 | POST `/api/match` | 조건 기반 매칭 | **없음** | I-1 |
| API-04 | GET `/api/organizations` | 청년센터·유관기관 | 없음 | I-2 |
| API-05 | GET `/api/meta` | 수집 범위, 기준일 | 없음 | I-2 |
| API-06 | POST `/api/counsel/sessions` | 동의 기록, 상담 ID 발급 | 없음 | I-3 |
| API-07 | POST `/api/counsel/analyze` | 상황 분석 | 1회 | I-3 |
| API-08 | POST `/api/counsel/answer` | 글로 쓴 추가 답변 분석 | 1회 | I-4 |
| API-09 | POST `/api/counsel/respond` | 매칭 + 요약 + 질문 | 1회 | I-3(요약), I-4(질문) |

### API-01 목록

- 쿼리: `category`, `regionCode`, `status`, `page`, `pageSize(≤50)`
- 응답: `{ items: PolicyCard[], total, page, dataAsOf }`

### API-02 상세

- 응답: requirements FR-06의 11개 항목, 조건 원문, `verifiedAt`, `verificationStatus`, `recruitStatus`. 값이 없으면 `null`(화면에서 "확인되지 않음").
- 개인별 판정은 API-03에 `policyIds`를 넣어 받는다.

### API-03 매칭

```json
// 요청
{ "profile": { "age": {"value": 25, "status": "confirmed", "origin": "form"}, "interests": ["jobs"], "goals": [], "inferredNeeds": [], "plannedChanges": [], "sensitive": {} },
  "policyIds": null, "include": ["excluded"] }
// 응답
{ "groups": { "A": [], "B": [], "C": [], "D": [] }, "excluded": { "ineligible": [], "closed": [] },
  "expansion": { "applied": false, "steps": [] },
  "questions": [ { "field": "householdIncome", "text": "…", "why": "…", "options": [] } ],
  "dataAsOf": "…", "configVersion": "…", "partial": false }
```

- 정책 카드에는 상세 이동에 필요한 최소 정보와 `Evaluation`을 담는다.
- `partial: true`면 결과가 전체가 아님을 표시한다 (EX-04-3).
- `questions`는 고정 문구다 (빠른 정책 찾기 적용 여부는 requirements OQ-6).

### API-06 상담 시작

- 요청: `{ "consent": true, "noticeVersion": "…" }` / 응답: `{ "consultationId", "expiresAt", "limits": { "textMax": 2000, "calls": 8, "rounds": 3 } }`
- `consent`가 true가 아니면 `CONSENT_REQUIRED`

### API-07 분석

- 요청: `{ "consultationId", "text": "마스킹된 서술 (≤2000자)" }`
- 서버: 동의·상한 확인 → 재마스킹·민감 표현 제거 → LLM → 스키마·근거 검증
- 응답: `{ "profile": Profile(모두 unconfirmed), "summary": string, "unknown": string[], "sensitiveToConfirm": string[], "crisis": "none"|"immediate_safety"|"livelihood" }`
- 원문은 저장·로그하지 않는다.

### API-08 글 답변

- 요청: `{ "consultationId", "field", "text" }` / 응답: 해당 필드의 `Field`(unconfirmed). 선택지 답변은 이 API를 쓰지 않는다.

### API-09 결과 생성

- 요청: `{ "consultationId", "profile", "askedFields": [], "round": 1 }`
- 서버가 **다시 매칭한다.** 클라이언트가 보낸 판정은 받지 않는다.
- 응답: API-03 응답 + `{ "counselSummary": string|null, "questions": [] (≤2), "roundsLeft" }`
- AI가 실패해도 200으로 매칭 결과를 돌려주고 `counselSummary: null`, 질문은 고정 문구

### API-04, 05

- API-04 쿼리: `regionCode`, `type`. 응답: 이름, 주소, 전화, 홈페이지, 확인일
- API-05 응답: 출처별 마지막 성공 수집일, 포함 지역, `isMock`

## 4. 이용 제한 (제안)

| 대상 | 제한 |
|---|---|
| API-01~05 | IP당 분당 60회 |
| API-06 | IP당 하루 5회 |
| API-07~09 | 상담당 합계 8회, 서비스 전체 일일 한도 |

수치는 운영하며 조정한다. AI 시간 제한은 20초, 재시도 1회 (제안).

## 5. 외부 API

| 대상 | 사용 위치 | 확정된 것 | **미확정 (확인 전 구현 금지)** |
|---|---|---|---|
| 온통청년 | 수집 | `GET /go/ythip/getPlcy`, `apiKeyNm`, `rtnType=json`, 본문 `resultCode=200`·`result.pagging`·`result.youthPolicyList`, 인증 실패 403 ([분석](../docs/youth-policy-api-analysis.md)) | 호출 제한, 최대 페이지 크기, 오류 코드, 일부 코드 의미, 이용 조건 |
| 기타 공식 API | 수집 | data-sources 4절 | 출처별 응답·제한 |
| OpenAI | API-07~09 | 서버에서만 호출 | 모델, 보관 설정, 한도 ([ai-architecture.md](ai-architecture.md)) |
| Supabase | 저장소 | 서버 전용 접근 | 리전·요금제 |

수집은 HTTP 경로로 노출하지 않고 별도 명령으로 실행한다. 예약 실행 방식은 [plan.md](plan.md) 참고.

## 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-12-07 | 초안 작성 |
| 2026-12-07 | Phase 2 구현 반영 (2절) |
| 2026-12-07 | API-01에 `q`(40자 이하, 제목·소개·혜택 검색) 추가, API-03 `questions`(최대 2, `field·label·text·why·sensitive`) 반환 (D-52). 2절의 "빈 배열" 설명은 이 항목으로 대체 |
| 2026-12-07 | `POST /api/counsel/analyze` 구현: 요청 `consent·noticeVersion·text·contextCleared`, 응답 `analysis·mock`. 오류 `CONSENT_REQUIRED`, `BLOCKED`, `UNSAFE_INPUT`, `TOO_LONG`, `AI_UNAVAILABLE`, `AI_INVALID_OUTPUT`, `UNAVAILABLE`. API-06·08·09는 미구현(서버 무상태, 질문·재매칭은 API-03) |
| 2026-12-07 | `AI_COUNSELING_ENABLED`·`APP_ENV`가 맞지 않으면 `/api/counsel/*`은 503 `UNAVAILABLE`. 처리 못한 예외는 500 `INTERNAL`(내용 없음) (D-76) |
