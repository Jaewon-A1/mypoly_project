# Plan: 데이터베이스 논리 설계

> 상태: 초안 (사용자 승인 대기)
> 최종 수정: 2026-12-07
> 기준: [data-schema.md](data-schema.md) (항목의 의미는 그 문서가 원본이다)

PostgreSQL(Supabase)을 전제로 한 설계다. Phase 5-1에서 [Migration](../supabase/migrations/20261207000000_init.sql)을 작성했으나 PGlite에서만 실행 검증했고 **Supabase에서는 실행하지 않았다**([검증 현황](../docs/db-verification.md)). 1~7절은 초안이며, 구현 기준은 **8절**이다.

## 1. 범위

- 저장: 정책 데이터, 출처·수집 기록, 기관, AI 이용 횟수
- **저장하지 않음:** 사용자 프로필, 서술 원문, 상담 기록, 민감정보, 추천 결과
- 정책 원본의 저장·재배포는 출처별 권한이 확인된 경우에만 한다 (`source_permissions`).

## 2. 테이블 후보의 조정

| 요청 후보 | 설계 | 이유 |
|---|---|---|
| policy_sources | `sources`(출처) + `policy_source_records`(원본 기록)로 분리 | 출처 정보와 정책별 원본은 단위가 다름 |
| youth_centers | `organizations`로 확장 | 유관기관도 같은 구조, `org_type`으로 구분 |
| policy_embeddings | I-5에서 추가 | MVP 불필요 |
| (추가) | `categories`, `regions`, `duplicate_candidates`, `ai_usage`, `rate_limits` | 코드 관리, 중복 검수, 상한 |

## 3. 관계

```mermaid
erDiagram
  sources ||--o{ policy_source_records : provides
  sources ||--o{ sync_logs : runs
  policies ||--o{ policy_source_records : has
  policies ||--o{ policy_conditions : requires
  policy_conditions ||--o{ policy_conditions : groups
  policies ||--o{ policy_categories : tagged
  categories ||--o{ policy_categories : used
  policies ||--o{ policy_regions : covers
  regions ||--o{ policy_regions : used
  policies ||--o{ policy_versions : history
  regions ||--o{ organizations : located
```

## 4. 테이블

`PK` 기본키, `FK` 외래키. 모든 테이블에 `created_at`, `updated_at`(timestamptz).

### sources

| 필드 | 타입 | 비고 |
|---|---|---|
| id | text PK | `S01` 등 data-sources ID |
| name, url | text | |
| method | text | api / file / crawl / manual |
| enabled | boolean default false | 출처 활성 여부 |
| attribution | text null | 출처 표시 문구 |

### source_permissions

`source_id FK, permission text(collect/store/process/ai_transfer/publish/commercial), status text(allowed/conflicting/unconfirmed/forbidden) default 'unconfirmed', evidence_url text null, checked_at date null, checker_role text null, conditions text null`, PK `(source_id, permission)`. 제약: `allowed`이면 `evidence_url`, `checked_at` 필수. 데이터셋마다 `sources` 한 행을 둔다.

### policies

| 필드 | 타입 | 비고 |
|---|---|---|
| id | uuid PK | 재수집해도 유지 |
| type | text | policy / program / space |
| title | text not null | |
| summary, benefit_text, apply_method, documents, contact | text null | null = 미확인 |
| benefit_amount | jsonb null | 최소·최대·주기·원문 |
| operator_name, supervisor_name | text null | |
| source_url | text not null | |
| apply_url | text null | |
| apply_start, apply_end | timestamptz null | |
| apply_period_type | text | fixed / always / closed / unknown |
| apply_period_text | text null | |
| program_year | smallint null | |
| round | text null | |
| series_key | text null | 사업 묶음 (병합 아님) |
| situation_tags, goal_tags | text[] | |
| eligibility_completeness | text not null default 'unknown' | complete / partial / unknown |
| verification_status | text not null | data-schema 6절 |
| publish_state | text not null | published / held |
| data_origin | text not null | official / manual. **Mock은 DB에 넣지 않는다** |
| dedup_key | text | 정규화 제목+기관+지역+연도+회차 |
| collected_at, verified_at | timestamptz not null | |
| source_updated_at | timestamptz null | |

모집 상태는 저장하지 않고 조회 시 기간과 기준일(Asia/Seoul)로 계산한다. 낡은 상태가 남는 것을 막는다.

- 인덱스: `(publish_state)`, `(apply_end)`, `(dedup_key)`, `(series_key)`
- `dedup_key`는 유일 제약이 아니다. 자동 병합 조건은 data-schema 7절을 따른다.

### policy_conditions

| 필드 | 타입 | 비고 |
|---|---|---|
| id | uuid PK | |
| policy_id | uuid FK → policies, cascade | |
| parent_id | uuid FK → policy_conditions null | 묶음 |
| node_type | text | all_of / any_of / condition |
| role | text | required / exclusion / preferred |
| kind | text null | age, residence, income … |
| constraint_state | text null | none / specified / text_only / unknown |
| value | jsonb null | kind별 구조, 앱에서 스키마 검증 |
| original_text | text null | |
| structured_by | text | source / manual / auto |
| sensitive | boolean default false | |
| source_record_id | uuid FK null | 근거 |

인덱스: `(policy_id)`. 제약: `node_type='condition'`이면 `kind`, `constraint_state` 필수.

### 검증 수준·근거 (후보, data-schema 6.1)

- `policy_conditions`에 추가: `verification_level smallint`, `anomaly text`, `assumed boolean`
- `condition_evidence(id, condition_id FK cascade, source_record_id FK, field text, quote text, start_pos int, end_pos int, content_hash text)`
- `processing_runs(id, method text(rule/ai/manual), version text, started_at, input_tokens int null, output_tokens int null, status text)`; 조건은 `processing_run_id`로 참조
- `condition_reviews(id, condition_id FK, action text(approve/edit/reject), reviewer_role text, reviewed_at, source_url text)`
- 정책의 수준은 저장하지 않고 조건에서 계산한다 (조회 성능 문제가 있으면 캐시 열 추가)

### categories / policy_categories

- `categories(code text PK, name text)` — requirements 4절의 8개
- `policy_categories(policy_id FK, category_code FK, is_primary boolean)`, PK `(policy_id, category_code)`, 정책당 주 분야 1개(부분 유일 인덱스), 인덱스 `(category_code)`

### regions / policy_regions

- `regions(code text PK, name text, level text, parent_code text null FK, valid_from date, valid_to date null)` — 코드 자릿수는 공식 자료와 API 분석 후 확정
- `region_successions(old_code FK, new_code FK, relation text(contains/partial))`, PK 두 코드
- `source_region_map(source_id FK, source_code text, region_code FK null)`, PK `(source_id, source_code)` — 대응 실패는 null로 남겨 검수
- `policies.region_scope text` (nationwide / restricted / unknown). 조건의 기준(거주·근무 등)은 `policy_conditions.value`에 둔다
- `policy_regions(policy_id FK, region_code FK)`, PK 두 필드, 인덱스 `(region_code)`

`policy_regions`는 **목록 검색용 요약**이다. 자격 판정은 `policy_conditions`를 쓴다. 지역 행이 없다고 전국을 뜻하지 않는다.

### policy_source_records

| 필드 | 타입 | 비고 |
|---|---|---|
| id | uuid PK | |
| policy_id | uuid FK null | 병합 되돌리기 가능 |
| source_id | text FK | |
| external_id | text not null | 원본 ID, 없으면 URL |
| raw | jsonb | 담당자 성명·개인 연락처 제거 후 |
| content_hash | text | 변경 감지 |
| first_seen_at, last_seen_at | timestamptz | |
| missing_count | smallint default 0 | 3회면 `unavailable` |

**유일 제약 `(source_id, external_id)`** — 같은 원본은 갱신. 인덱스 `(policy_id)`.

### policy_versions

`id uuid PK, policy_id FK, version int, snapshot jsonb(정책+조건), changed_fields text[], reason text(sync/review/merge), created_at`. 유일 `(policy_id, version)`. 보관 기간은 SQ-3(최소 2년 권장).

### organizations

`id uuid PK, org_type text(youth_center/related), source_id FK, external_id text, name text, region_code FK null, address text null, phone text null, url text null, verified_at timestamptz`. 유일 `(source_id, external_id)`, 인덱스 `(region_code, org_type)`.

### sync_logs

`id bigint PK, source_id FK, started_at, finished_at, status text(success/partial/failed), fetched int, created int, updated int, held int, error_code text null, message text null`. 메시지에 인증키와 요청 URL을 넣지 않는다. 인덱스 `(source_id, started_at desc)`.

### duplicate_candidates

`id uuid PK, policy_a FK, policy_b FK, reason text, status text(open/merged/rejected)`. 유일 `(policy_a, policy_b)`.

### ai_usage

`consultation_id uuid PK(무작위), consent_version text, call_count smallint, input_tokens int, output_tokens int, expires_at timestamptz`. **내용·프로필·IP를 넣지 않는다.** 만료 후 삭제하고, 일별 합계는 `ai_usage_daily(date PK, consultations, calls, input_tokens, output_tokens)`로 남긴다.

### rate_limits

`key_hash text, window_start timestamptz, count int`, PK 앞의 두 필드. `key_hash`는 IP를 주기적으로 바뀌는 비밀값으로 해시한 값이며 짧게 보관한다. 호스팅의 제한 기능으로 충분하면 만들지 않는다.

### policy_embeddings (I-5)

`policy_id FK, chunk_no smallint, content_hash text, model text, embedding vector(n)`, PK `(policy_id, chunk_no, model)`. 차원과 인덱스 종류는 모델 확정 후 정한다.

## 5. 접근 권한 (RLS)

- 모든 테이블에 RLS를 켜고 **익명·일반 사용자 정책을 만들지 않는다.** 공개 키로는 아무것도 읽지 못한다.
- 서버는 서버 전용 비밀 키로 접근한다. 이 키는 RLS를 우회하므로 서버 코드와 수집 작업에만 둔다.
- 브라우저에 Supabase 클라이언트를 넣지 않는다.
- 마이그레이션마다 필요한 권한(GRANT)과 RLS를 함께 쓴다. 새 테이블의 API 자동 노출은 중단되는 방향이므로 서버 키로 접근이 되는지도 시험한다.

## 6. 검수 데이터

(2026-12-08 변경, D-87) 검수 파일 방식 대신 로컬 전용 검수 앱을 쓴다. 초안 테이블과 역할은 [review-system-spec 7절](review-system-spec.md)이며 아직 만들지 않았다.

## 7. 변경 관리

스키마 변경은 마이그레이션 파일로만 한다. 삭제·타입 변경 등 중대한 변경은 승인을 받는다.

## 8. Phase 5-1 구현 기준 (2026-12-07, PGlite 실행 검증)

스키마 `mypoly` (Supabase가 자동 노출하는 `public`을 쓰지 않는다). 데이터 의미의 원본은 [canonical-model.md](canonical-model.md)와 `src/domain/model/`이며 행 대응은 `src/server/repositories/rows.ts`다.

### 8.1 초안에서 바뀐 것

| 초안 | 구현 | 이유 |
|---|---|---|
| Mock은 DB에 넣지 않음 | `environment.data_kind`가 `mock`/`real`. 출처·정책의 가상 여부가 다르면 거부 | 가상 Seed 검증 승인(D-78)과 혼합 방지 |
| `policies`는 병합된 1건, uuid | **출처별 기록 1행**, 표준 ID(text), `unique(source_id, external_id)`. 병합은 조회 시 | 권한을 잃은 출처의 값이 자동으로 빠짐 |
| `condition_reviews`, `policy_versions` | `policy_reviews`(정책·조건), `policy_change_log`(바뀌기 전 행) | 단순화 |
| `processing_runs` | 만들지 않음 | AI 구조화 전 |
| `ai_usage`, `rate_limits` | 만들지 않음 | 5-4·5-6에서 설계 |
| 검증 수준은 조건에서 계산 | 유지 (`policy_conditions.verification_level`) | |

### 8.2 테이블과 관계

```mermaid
erDiagram
  sources ||--o{ source_permissions : has
  sources ||--o{ source_permission_history : logs
  sources ||--o{ policies : provides
  sources ||--o{ policy_source_records : raw
  sources ||--o{ sync_logs : runs
  sources ||--o{ organizations : provides
  policies ||--o{ policy_categories : tagged
  categories ||--o{ policy_categories : used
  policies ||--o{ policy_conditions : requires
  policy_conditions ||--o{ policy_conditions : groups
  policy_conditions ||--o{ condition_evidence : proven
  policies ||--o{ policy_regions : covers
  regions ||--o{ policy_regions : used
  regions ||--o{ region_successions : succeeds
  policies ||--o{ policy_reviews : reviewed
  policies ||--o{ policy_source_records : from
  policies ||--o{ duplicate_candidates : similar
```

`environment`(단일 행), `source_region_map`, `policy_change_log`, `deletion_requests`(삭제 요청·결과) 포함 20개와, 후속 Migration의 `policy_revisions`(정책별 개정 번호) 1개. **사용자 프로필·서술·상담·민감정보 테이블은 없다.**

### 8.3 강제 규칙 (DB)

| 규칙 | 장치 |
|---|---|
| 권한 기본 미확인, `allowed`에는 근거·확인일 | 기본값, CHECK |
| 원본·기관은 **수집+저장**, 정책은 **수집+저장+가공** | 저장 전 트리거 (V-37). 철회 후에는 보류·삭제만 |
| 근거의 출처 = 정책 기록의 출처 | 저장 전 트리거 |
| 철회 데이터 삭제 | 승인된 요청만, 소유자만 `execute_deletion` |
| 보류 정책과, **수집·저장·가공·게시** 중 하나라도 없는 출처는 비공개 | `published_*` 뷰, 저장소(`canServe`) |
| `complete`는 검수 완료 + 모든 조건 L4 | CHECK + 지연 트리거 |
| 구조화 조건에는 근거 | 지연 트리거 |
| 게시 승인 없이는 공개 내용이 바뀌지 않음 | 직접 쓰기 차단 트리거 + `apply_draft` (KI-58, [review-system-spec 7절](review-system-spec.md)) |
| 겹친 트랜잭션도 위 두 규칙을 지킴 | 정책·조건·근거 변경 전에 `policy_revisions` 행 갱신 (KI-52). 검수 저장은 `lock_policy`로 시작 |
| 가상·실제 혼합 금지 | 트리거 |
| 변경·권한 이력 | 정의자 권한 트리거만 기록. 검수 기록은 추가만 |
| 데이터가 있는 DB의 환경 종류 고정 | 트리거 |

### 8.4 접근 권한

| 역할 | 용도 | 할 수 있는 것 |
|---|---|---|
| `mypoly_reader` | 사용자 요청을 처리하는 서버 | `published_*` 뷰, 분야·지역 조회만 |
| `mypoly_ingest` | 수집·검수 작업 (사용자 요청 경로에서 사용 안 함) | 정책 읽기·쓰기. **출처·권한·환경은 읽기만**, 이력은 쓰기 불가, 검수 기록은 추가만 |
| `anon`, `authenticated` | Supabase 공개 역할 | **아무것도** |
| 서비스 역할 키 | RLS를 우회 | 마이그레이션 외 사용하지 않는 것을 목표. 브라우저에 절대 넣지 않음 |

모든 테이블에 RLS. 브라우저에는 DB 클라이언트와 키를 두지 않는다(정적 검사).

### 8.4.1 장기 역할 분리 (설계만, 미구현)

| 역할 | 할 수 있는 것 | 할 수 없는 것 | 지금 |
|---|---|---|---|
| DB 소유자 | 스키마 변경, 삭제 실행 | 사용자 요청 처리에 쓰지 않음 | 권한 관리까지 겸함 |
| 권한 관리 담당 `mypoly_rights` | `sources`·`source_permissions` 변경, 삭제 요청 | 정책 내용 수정, 자기 요청 승인 | 없음 |
| 수집 담당 `mypoly_collector` | 원본, 정책 초안(보류), 수집 기록 | 게시 상태·검증 수준·검수 상태 변경, 권한 변경 | `mypoly_ingest`에 합쳐짐 |
| 검수 담당 `mypoly_reviewer` | 검증 수준·검수 상태·게시 상태, 검수 기록 추가 | 원본 수정, 권한 변경 | `mypoly_ingest`에 합쳐짐 |
| 서비스 읽기 `mypoly_reader` | 공개 뷰 | 그 외 전부 | 구현 |

수집·검수를 나누려면 열 단위 GRANT나 트리거가 필요하다. 검수 입력 방식을 정할 때(5-2) 구현한다. 삭제 승인자와 요청자 분리는 지금 DB가 강제하지 않는다.

### 8.5 남은 것

- 로컬 Supabase·운영 검증 ([db-verification.md](../docs/db-verification.md) 2절), 권한 관리·수집·검수 역할 분리(8.4.1)
- 접속 구현(`PolicyStore`)과 드라이버 선택 (패키지 승인), 환경변수
- 검수·수집 쓰기 경로, 조회 성능(지금은 전체를 읽어 서버에서 병합), 되돌리기 Migration
- `data_origin = manual`의 행 변환 (현재 변환은 mock/official만)

## 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-12-07 | 초안 작성 |
| 2026-12-08 | 개정 번호 Migration (D-86), 검수 방식 변경 (D-87) |
| 2026-12-08 | 원문 변경 기본 보류(`source_harmless_fields`), 구조화 작업(`structuring_jobs`)·후보 초안 함수 |
| 2026-12-08 | 원문 버전·변경 감지(`source_changes`), 구조 변경 재평가 |
| 2026-12-08 | 검수 기록 Migration: `draft_condition_reviews`·`draft_events`, `review_condition`, 검증 수준 강제 |
| 2026-12-08 | 게시 승인 Migration: `policy_drafts`·`publish_events`, `withdrawn`, 검수 역할 3종 (D-92·93) |
| 2026-12-07 | 8절 Phase 5-1 구현 기준 (D-78) |
| 2026-12-07 | PGlite 실행 검증 반영: 공개 조건, 쓰기 역할 제한, 이력 보존 (D-79~81) |
| 2026-12-07 | 네 권한 게이트, 삭제 절차, 근거 출처 강제, 역할 분리 설계 (D-80~83) |
