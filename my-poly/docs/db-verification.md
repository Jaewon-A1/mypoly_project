# DB 검증 현황과 실제 연결 계획

> 기준일: 2026-12-07. 설계는 [specs/database-design.md](../specs/database-design.md) 8절.
> 3~5절의 외부 도구·서비스 설명은 **설치하거나 공식 문서로 다시 확인하지 않은 사전 지식**이다. 도입 직전에 확인한다.

## 1. 검증 수준

| 수준 | 상태 | 범위 |
|---|---|---|
| 정적 SQL 검토 | 실행 (`tests/db/schema.test.ts`) | 글자 검사 |
| 메모리 저장소 | 실행 (`tests/db/repository.test.ts`) | 행 변환, 저장소 판단 |
| **PGlite SQL 실행** | 실행 (`npm run test:db`) | Migration, Seed, 제약, 트리거, 역할·RLS, 저장소·매칭 |
| 로컬 Supabase | **안 함** | 2절 |
| 운영 환경 | **안 함** | |

PGlite 0.6.1(Apache-2.0, 개발 의존성)은 WASM으로 만든 PostgreSQL이며 보고하는 버전은 19.0, 확장은 `plpgsql`뿐이다. 운영 DB로 채택한 것이 아니다.

## 2. PGlite로 확인하지 못한 것 (로컬 Supabase에서 다시 검증)

| # | 항목 | 이유 |
|---|---|---|
| S-1 | Supabase의 PostgreSQL 버전(15·17 계열)에서 Migration·Seed 실행 | PGlite와 주 버전이 다름 |
| S-2 | `supabase db reset`의 적용 순서, CLI의 Seed 적재 | CLI 없음 |
| S-3 | Supabase `postgres` 역할(진짜 슈퍼유저가 아님)로 `create role`, 소유권, `security definer` | PGlite는 슈퍼유저 |
| S-4 | 실제 `anon`·`authenticated`·`service_role`의 기본 권한(default privileges) | 이름만 흉내 냄 |
| S-5 | Data API(PostgREST)가 `mypoly`를 노출하지 않는지, 키로 호출했을 때의 응답 | API 계층 없음 |
| S-6 | JWT·Auth와 RLS | 인증 계층 없음 |
| S-7 | 로그인 계정에 `mypoly_reader`를 부여한 **실제 접속**의 권한 | 한 접속에서 `set role`만 시험. 슈퍼유저 접속은 `reset role`로 되돌아올 수 있음 |
| S-8 | 연결 풀러(트랜잭션 모드), 동시 쓰기, 잠금, 격리 수준 | 단일 접속 |
| S-9 | 서버 로그에 오류 본문(행 값)이 남는지 | 로그 계층 없음 |
| S-10 | 성능, 백업·복구, 되돌리기 | 범위 밖 |

### 의도된 우회 경로 (운영 규칙으로 막아야 함)

- 소유자·슈퍼유저·`BYPASSRLS`(`service_role`)는 RLS를 무시한다. 사용자 요청 경로에서 이 자격으로 접속하지 않는다.
- `published_*` 뷰는 소유자 권한으로 실행된다. 접근 제한은 **뷰의 조건과 GRANT**가 담당하며 RLS가 아니다.
- 공개 뷰에는 `reviewer_role_id`, `review_reason`이 있다. 읽기 역할은 서버 전용이며, 검수 사유에 비공개 내용을 적지 않는다.

## 3. 이용 권한 철회 시 보관·삭제 (제안, 결정 필요)

| 시점 | 조치 | 현재 |
|---|---|---|
| 즉시 | 게시·저장·가공 중 하나라도 `allowed`가 아니면 조회 차단, 병합에서 제외 | 구현 |
| 즉시 | 내용 수정 차단. 보류·삭제는 가능 | 구현 |
| 기한 내 | 저장 권한 철회: 원본 기록, 정책, 조건·근거 삭제 | **절차 없음** (수동 SQL) |
| 기한 내 | `policy_change_log`의 변경 전 사본 삭제 | **삭제해도 사본이 남음.** 쓰기 역할은 못 지우며 소유자만 가능 |
| 유지 | 권한 이력, 검수 기록(누가·언제·무엇). `note`에 원문을 적지 않음 | 정책을 지워도 남음 |

기존 명세(requirements의 해당 예외, data-source-fallback-spec)대로 **삭제는 사용자 승인 후**에만 한다. 자동 삭제는 만들지 않는다.

제안: 승인 요청과 삭제의 기한은 **출처의 약관·답변에 기한이 있으면 그것, 없으면 30일**. 가공 권한만 철회되면 원본은 두고 가공 결과를 삭제한다. 게시 권한만 철회되면 삭제하지 않고 숨긴다. 백업 사본의 처리는 요금제 확정 후 정한다.

## 4. 접속 방식 비교 (설치하지 않음)

| 항목 | `@supabase/supabase-js` | `pg` | `postgres` |
|---|---|---|---|
| 방식 | HTTPS Data API | PostgreSQL 직접 접속 | 직접 접속 |
| `mypoly` 스키마 | API에 **노출 설정 필요** | 그대로 | 그대로 |
| 읽기 역할 적용 | 전용 JWT 또는 `service_role`(RLS 우회) | 로그인 계정에 `mypoly_reader` 부여 | 같음 |
| 한 시점의 일관된 읽기 | 요청 6번이 따로 실행됨 (DB 함수 필요) | 트랜잭션 | 트랜잭션 |
| `PolicyStore` 연결 | 가능 | 가능 (PGlite 시험 코드와 같은 SQL) | 가능 |
| 서버리스 배포 | 연결 관리 불필요 | 풀러 필요 | 풀러 필요, 트랜잭션 모드에서 `prepare: false` |

**추천: `pg`.** 스키마를 API에 노출하지 않고, 최소 권한 역할을 그대로 쓰며, `service_role` 키가 필요 없다. 배포 환경이 직접 접속을 못 하면 다시 비교한다.

연결 시 지킬 것: 접속 문자열은 서버 환경변수에만, `NEXT_PUBLIC_` 금지, TLS 검증 유지, 읽기 전용 로그인 계정, 반복 읽기(repeatable read) 트랜잭션, 오류 본문 로그 금지. `POLICY_REPOSITORY`는 아직 `mock`만 받는다.

## 5. Docker Desktop·Supabase CLI (설치하지 않음)

**필요성:** 2절의 S-1~S-9는 이것(또는 클라우드 프로젝트) 없이는 확인할 수 없다. 실제 데이터를 넣기 전에 필요하다.

| 필요 환경 | 내용 |
|---|---|
| 운영체제 | Windows 11 Home은 WSL 2 백엔드 사용. 하드웨어 가상화 활성화 |
| 자원 | 메모리 8GB 이상 권장, 이미지용 디스크 수 GB |
| 권한 | 관리자 설치, 재부팅 가능성 |
| 라이선스 | Docker Desktop은 개인·소규모 조직 무료. 조직 규모에 따라 유료 |

절차: (1) WSL 2 상태 확인·설치 → (2) Docker Desktop 설치 → (3) Supabase CLI (프로젝트 개발 의존성 `supabase` 권장) → (4) `supabase init` → (5) `supabase start` → (6) `supabase db reset`(Migration·Seed 적용) → (7) 2절 목록 검증. 로컬 실행에는 Supabase 계정이 필요 없다. `supabase login`·`link`는 하지 않는다.
