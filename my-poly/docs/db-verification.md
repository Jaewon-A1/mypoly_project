# DB 검증 현황과 실제 연결 계획

> 기준일: 2026-12-08 (2.3~2.7, 3.1). 설계는 [specs/database-design.md](../specs/database-design.md) 8절.
> 5절은 2026-12-07에 공식 문서로 확인했다. 4절의 드라이버 비교는 설치·문서 확인 전의 사전 지식이다.

## 1. 검증 수준

| 수준 | 상태 | 범위 |
|---|---|---|
| 정적 SQL 검토 | 실행 (`tests/db/schema.test.ts`) | 글자 검사 |
| 메모리 저장소 | 실행 (`tests/db/repository.test.ts`) | 행 변환, 저장소 판단 |
| **PGlite SQL 실행** | 실행 (`npm run test:db`) | Migration, Seed, 제약, 트리거, 역할·RLS, 저장소·매칭 |
| **로컬 Supabase** | 실행 (`npm run test:supabase`) | PostgreSQL 17.12. PGlite 테스트 전체와 `local.supabase.test.ts` (2.1) |
| **DB 모드 브라우저** | 실행 (`npm run test:e2e:db`) | 빌드한 서버 + 로컬 Supabase, 360·768·1280 (2.4) |
| 운영 환경 | **안 함** | |

PGlite 0.6.1(Apache-2.0, 개발 의존성)은 WASM으로 만든 PostgreSQL이며 보고하는 버전은 19.0, 확장은 `plpgsql`뿐이다. 운영 DB로 채택한 것이 아니다.

## 2. PGlite로 확인하지 못한 것 (로컬 Supabase에서 다시 검증)

### 2.1 로컬 Supabase 결과 (2026-12-07, 가상 데이터)

| # | 결과 |
|---|---|
| S-1·2 | 확인. CLI 3.5.0이 PostgreSQL 17.12에 Migration·Seed 적용. 기존 PGlite 테스트 64개도 통과 |
| S-3 | 확인, **차이 있음.** `postgres`는 슈퍼유저가 아니며 자기가 만든 역할로 `set role` 하려면 `SET` 권한을 따로 받아야 함 (시험 준비에서만 부여) |
| S-4 | 확인. `anon`·`authenticated`·`service_role`은 `mypoly`에 권한 없음 |
| S-5 | 확인. anon·service_role 키 모두 PostgREST에서 `mypoly` 거절(PGRST106) |
| S-6 | 확인 (2026-12-08). 로컬 서명 비밀로 만든 `authenticated` 토큰도 `mypoly` 거절. Auth 로그인 흐름과 RLS의 사용자별 동작은 대상 아님 |
| S-7 | 확인. 로그인 계정 `mypoly_app`은 공개 뷰만 읽음. `reset role` 뒤에도 원본 테이블·쓰기·역할 상승 거절 |
| S-8 | 확인. 트랜잭션 모드 풀러 동시 읽기, 동시 쓰기·잠금 시간 제한 (2.5) |
| S-9 | 확인, **주의.** 제약 위반 시 DB 로그에 행 전체 값과 SQL 문이 남음 (KI-51) |
| S-10 | 부분. 로컬 백업·복구 (2.5). 성능·되돌리기 Migration은 안 함 |

빌드한 서버(`POLICY_REPOSITORY=db`)로 수동 확인: 49건 표시 → 게시 권한 철회 시 48건 → DB 중단 시 안내 문구와 503 → 재시작 후 49건. HTTP 응답만 확인했고 브라우저 화면 검사(E2E)는 Mock 저장소 기준이다.

로컬 스택의 네트워크 노출과 조치는 2.3. 가상 데이터만 넣고, 쓰지 않을 때는 `npm run db:stop`.

### 2.3 네트워크 노출 (2026-12-08)

| 확인 | 결과 |
|---|---|
| 공식 권장(`host_binding_ipv4=127.0.0.1` 네트워크 + `--network-id`) | **효과 없음.** Docker Desktop 4.101.0(Engine 29.10.1)에서 포트가 `0.0.0.0`·`[::]`에 열림 |
| 방화벽 | Docker의 '공용' 인바운드 **허용** 규칙이 있고 이더넷이 '공용'. 노출이 실제였음 |
| 조치 | 사용자가 차단 규칙 `MyPoly local Supabase block`(TCP 54320-54329, 모든 프로필) 추가. 규칙의 존재는 확인 |
| **다른 기기에서의 접속 차단** | **미확인.** 이 PC에서 자기 IP로는 연결됨(로컬 트래픽은 차단 대상이 아님) |
| 기본 비밀번호 | `postgres`·`supabase_admin`(슈퍼유저)에 적용. 스크립트·테스트의 관리 작업에만 사용 |
| 읽기 계정 | `mypoly_app`. 실행마다 새 비밀번호, 파일에 저장 안 함, SQL에는 SCRAM 검증값만 |
| Auth | 자가 가입 차단 (`signup_disabled` 확인) |
| DB 모드 웹 서버 | `127.0.0.1`에만 열도록 지정 |

`npm run db:start`는 포트가 127.0.0.1 전용이 아니고 차단 규칙도 없으면 스택을 내린다. `npx supabase start`를 직접 실행하면 이 검사가 없다.

### 2.4 DB 모드 브라우저 (174건 통과)

정책 조회, 빠른 정책 찾기, 추천·상세, 추가 질문·재매칭, 접근성 자동 검사, 게시 권한 철회 반영, DB 중단 시 안내·503(가상 데이터 대체 없음, 접속 정보 미노출), 재시작 후 복구.

**제외:** DB 모드에서는 상담이 항상 꺼지므로(`src/server/features.ts`) `counsel.spec.ts`와 상담 입력창이 필요한 시험(`playwright.db.config.ts`의 `NEEDS_COUNSELING`). 이들은 Mock 모드 E2E에서 실행한다.

### 2.5 동시성·시간 제한·백업 복구

| 항목 | 결과 |
|---|---|
| 같은 정책에 동시 쓰기 20건 | 모두 반영, 변경 이력 20건 |
| 두 검수자의 동시 저장 | `updated_at` 조건을 쓰면 한 명만 저장 |
| 완전성 확정 ↔ 조건 변경, 근거 동시 삭제 | 수정 전 10건 모두 위반 재현, 수정 후 통과 (2.7) |
| 연결 풀(최대 5) | 동시 조회 100건 성공 |
| 잠금 중 조회 | 모두 사용 불가. 서버에 대기 질의가 남던 문제 수정 (KI-55) |
| 백업·복구 | `mypoly` 스키마 `pg_dump` → 새 DB `pg_restore`, 전 테이블 행 수·내용 일치. **백업 뒤의 권한 철회는 되살아나므로 다시 적용해야 함** |

확인하지 않은 것: 역할·계정까지 포함한 전체 클러스터 복구, Supabase의 관리형 백업·PITR, 큰 데이터의 복구 시간, 성능.

### 2.6 DB 로그 (KI-51, `tests/db/logs.supabase.test.ts`)

| 실패한 쓰기의 주체 | 남는 것 |
|---|---|
| 소유자(RLS 우회) | 행 전체 값(DETAIL). 값을 SQL에 직접 넣으면 SQL 문도 |
| RLS를 받는 쓰기 역할 | 행 값은 안 남음. SQL에 직접 넣은 값은 SQL 문으로 남음 |
| 위 + 매개변수 사용 | 값이 남지 않음 |
| 쓰기 역할 + `terse`, `log_min_error_statement=panic` | 직접 넣은 값도 남지 않고 오류·제약 이름은 남음 |
| 형 변환 오류 | **어느 설정에서도** 입력값이 오류 문장에 남음 |
| 제약 함수의 오류 (형식에 맞는 값) | 식별자(정책 ID 등)가 오류 문장에 남음. **앱 검증으로 막히지 않음** |
| 접속 풀러·API 게이트웨이 로그 | 실패한 값이 남지 않음 (풀러 경유 1건으로 확인) |
| 평문 비밀번호 DDL (`log_statement=ddl`) | 남음. SCRAM 검증값을 보내면 원문 없음. 로그인 실패의 비밀번호는 안 남음 |

**규칙 (쓰기 경로를 만들 때):** RLS를 받는 계정으로만 쓰기, 모든 값은 매개변수, 저장 전에 스키마 검증(형 변환 오류 방지), 비밀번호는 평문 DDL 금지. 로그 수준을 낮추는 설정은 장애 분석 정보(SQL 문)가 줄어 **적용하지 않았다** (결정 필요). 로컬의 `postgres` 계정은 `log_error_verbosity`를 바꿀 수 없고(42501) `log_min_error_statement`는 바꿀 수 있다.

| 항목 | 로컬 | 운영 (Supabase Cloud) |
|---|---|---|
| 보존 | Docker `local` 로그 드라이버, 기간 기준 없음(크기 순환) | 요금제별 Free 1일·Pro 7일·Team 28일·Enterprise 90일 ([문서](https://supabase.com/docs/guides/platform/logs)) |
| 접근 | 이 PC에서 Docker를 쓸 수 있는 계정 | 프로젝트 구성원 권한 (**미확인**) |
| 삭제 | `npm run db:stop`으로 컨테이너와 함께 삭제 | 개별 삭제 가능 여부 **미확인** |
| 로그 설정 변경 | 위와 같음 | 허용 범위 **미확인** |

### 2.7 KI-52 동시성 (`tests/db/concurrency.supabase.test.ts`)

별도 접속 두 개가 각각 바꾸고 검사를 마친 뒤 커밋하는 순서를 고정해 재현했다.

| 시나리오 | 수정 전 | 수정 후 (read committed / repeatable read) |
|---|---|---|
| 검수 완료 ↔ 검증 수준 하향 (양쪽 순서) | 위반 | 나중 것 P0001 / 40001 |
| 검수 완료 ↔ 미검수 조건 추가 (양쪽 순서) | 위반 | P0001 / 40001 |
| 근거 두 개를 각각 삭제 | 근거 없는 조건 | P0001 / 40001 |

개정 번호 절차(`lock_policy` → 번호 비교): 동시 검수 요청 8건 중 1건 저장, 진행 중이던 조건 추가·값 수정·삭제·근거 변경 뒤의 검수 완료 거절, 롤백 시 번호 불변, `lock_timeout` 55P03 후 재시도 성공, 교착 40P01 감지, 쓰기 역할의 번호 직접 변경 42501. PGlite는 접속이 하나라 번호 증가·연쇄 삭제·L4 기준만 확인한다.

**한계:** 번호 비교는 쓰는 쪽이 해야 한다. DB는 규칙 위반만 막고, "검수자가 못 본 L4 조건이 추가됐다"는 막지 않는다. 순서를 지키지 않는 일괄 쓰기는 교착으로 취소될 수 있다. 같은 정책의 쓰기는 직렬화된다.

### 2.8 게시 승인 강제 (KI-58)

PGlite와 로컬 Supabase에서 같은 시험(`publish-approval.pglite.test.ts`): 쓰기 역할의 직접 게시·수정·삭제 9종 거절, 검수 역할의 직접 쓰기 거절, 함수 실행 권한 분리, 승인 전 기존 공개본 유지, 최초 공개, 미검수·낡은 버전·낡은 번호·권한 철회·L4 미달 게시 거절, 중단과 기록, 삭제 후 초안 0건. 로컬 Supabase의 별도 접속으로: 같은 초안 동시 승인 1회, 승인↔초안 수정, 승인↔중단(항상 중단 상태).

확인하지 않은 것: 운영 환경, 로그인 계정을 통한 앱 경로(아직 없음).

### 2.9 개발 DB와 시험 DB 분리 (2026-12-08)

| | 개발(수동 검수) | 자동 시험 |
|---|---|---|
| 프로젝트·볼륨 | `my-poly` | `my-poly-test` (끝나면 삭제) |
| DB 포트 | 54322 | 54324 |
| 지우는 명령 | `npm run db:reset-dev -- delete-dev-data` (먼저 백업, 실제 데이터면 거절) | 시험 명령이 자동 |

시험·초기화 전에 접속 주소, 그 포트를 연 컨테이너, DB 안의 표식(`mypoly_meta.database_purpose = test`)을 모두 확인한다(`scripts/db/guard.ts`). 운영 DB는 없으며 로컬이 아닌 주소는 거절한다. **막지 못하는 것:** `npx supabase db reset`을 직접 실행하거나 소유자 접속으로 직접 지우는 것.

### 2.2 확인 항목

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

## 3. 이용 권한 철회 시 삭제 절차

원칙은 [data-source-fallback-spec.md](../specs/data-source-fallback-spec.md) 3.2. 가상 데이터로 검증했다(`tests/db/deletion.pglite.test.ts`). **실제 데이터 삭제는 승인 후에만 한다.**

1. 권한 상태를 바꾼다 → 공개 즉시 중단 (별도 작업 불필요)
2. 소유자가 `deletion_requests`에 범위(`all`/`derived`), 기한 근거(`immediate`/`contract`/`internal`), 기한을 기록
3. 승인자 역할과 승인일 기록
4. 소유자가 `select mypoly.execute_deletion(<id>);` → 잔존 0건이 아니면 전체 취소
5. DB 밖 확인: 내보낸 파일, `data/`의 원본, 배포 캐시, 서버 로그, 백업 만료일
6. 백업을 복구했다면 1을 먼저 다시 적용하고 4를 다시 실행

**DB 함수가 보장하지 않는 것:** WAL·백업·미정리 페이지의 물리적 사본, DB 밖 파일, 기한 초과 알림(자동화 없음), 요청 목록의 외부 보관(수동).

### 3.1 백업 복구 뒤 권한 재적용 (KI-56)

복구한 DB는 **최신 권한을 모르는 상태**로 본다. 최신 상태의 원장(출처별 사용 여부·권한·삭제 요청)은 DB·Git 밖에 보관한다(D-90). 보관 위치와 담당은 **미정**이다.

원장의 형식·무결성·일관성 검사는 [rights-ledger-spec](../specs/rights-ledger-spec.md)이다.

| 단계 | 할 일 |
|---|---|
| 0 | 서비스가 접속하지 않는 새 DB에 복구. 서비스 공개는 중지 |
| 1 | 모든 출처를 끈다 (`quarantine`) |
| 2 | 원장을 확인한다. **없거나 최신인지 모르면 여기서 멈춘다** (비공개 유지) |
| 3 | 권한 재적용 → 철회·삭제 재실행 → 원장이 허용한 출처만 켜기, 한 트랜잭션 (`applyLedger`) |
| 4 | 공개 중인 출처가 원장과 일치하는지 확인 (`unexpectedlyPublished`가 빈 목록), 삭제 대상 0건 |
| 5 | 사람이 확인한 뒤 서비스를 이 DB에 연결 |

가상 데이터로 검증했다(`tests/db/recovery.supabase.test.ts`, `ledger.test.ts`): 복구 직후 되살아남, 차단 후 0건, 파일 원장 적용, 원장 누락·손상, 빈 원장·승인 전 삭제, 불일치 차단, 중간 실패. **자동화·CLI는 없다.** 클라우드의 시점 복구처럼 같은 DB를 되돌리는 방식에서는 0단계(서비스 차단)를 따로 확인해야 한다.

## 4. 접속 방식 (`pg` 채택, D-83)

| 항목 | `@supabase/supabase-js` | `pg` | `postgres` |
|---|---|---|---|
| 방식 | HTTPS Data API | PostgreSQL 직접 접속 | 직접 접속 |
| `mypoly` 스키마 | API에 **노출 설정 필요** | 그대로 | 그대로 |
| 읽기 역할 적용 | 전용 JWT 또는 `service_role`(RLS 우회) | 로그인 계정에 `mypoly_reader` 부여 | 같음 |
| 한 시점의 일관된 읽기 | 요청 6번이 따로 실행됨 (DB 함수 필요) | 트랜잭션 | 트랜잭션 |
| `PolicyStore` 연결 | 가능 | 가능 (PGlite 시험 코드와 같은 SQL) | 가능 |
| 서버리스 배포 | 연결 관리 불필요 | 풀러 필요 | 풀러 필요, 트랜잭션 모드에서 `prepare: false` |

**추천: `pg`.** 스키마를 API에 노출하지 않고, 최소 권한 역할을 그대로 쓰며, `service_role` 키가 필요 없다. 배포 환경이 직접 접속을 못 하면 다시 비교한다.

연결 시 지킬 것: 접속 문자열은 서버 환경변수에만, `NEXT_PUBLIC_` 금지, TLS 검증 유지, 읽기 전용 로그인 계정, 반복 읽기(repeatable read) 트랜잭션, 오류 본문 로그 금지. 구현은 `src/server/repositories/pg.ts`. `POLICY_REPOSITORY=db`와 `DATABASE_URL`로 켜며 기본은 `mock`이다. `db`도 가상 데이터만 읽는다. 외부 접속의 TLS 검증은 실제 서버로 시험하지 않았다.

## 5. Docker Desktop·Supabase CLI

**상태 (2026-12-07): 설치 완료.** WSL·Docker Desktop 4.101.0(사용자), Supabase CLI 3.5.0(프로젝트 개발 의존성). `login`·`link`는 하지 않았다. 아래 5.1~5.3은 설치 전 기록이다.

### 5.1 이 PC (읽기 전용 확인)

| 항목 | 결과 | 문서 요구 |
|---|---|---|
| OS | Windows 11 **Home**, build 26300 | 아래 주의 |
| WSL | **미설치** | WSL 2.1.5 이상 |
| 가상화 | 하이퍼바이저 동작 중 | BIOS/UEFI 가상화 사용 |
| 메모리 / C: 여유 | 15.6GB / 382GB | 8GB |
| 관리자 | 계정은 관리자 그룹, 현재 실행은 일반 권한 | WSL 활성화에 필요 |
| LanmanServer | 실행 중, 자동 | 자동 시작 |
| 포트 54320~54327, 5432, 2375 | 사용·예약 없음 | |

**주의:** Docker 문서의 지원 버전 목록은 Windows 11 Enterprise·Pro·Education만 적고 있다. 다른 곳에 "Home·Education은 Linux 컨테이너만"이라는 문구가 있어 Home에서 Linux 컨테이너는 쓸 수 있는 것으로 읽히지만, 목록에 Home이 명시돼 있지는 않다. Supabase는 Linux 컨테이너를 쓴다.

기존 개발 환경: 하이퍼바이저가 이미 동작 중이라 새 충돌 가능성은 낮다고 보지만 확인한 것은 아니다. 다른 프로젝트의 3000 포트는 겹치지 않는다.

### 5.2 라이선스

Docker Desktop은 개인 사용, 교육, 비상업 오픈소스, 소규모 사업자(직원 250명 미만 **그리고** 연 매출 1천만 달러 미만)에 무료. 큰 조직의 업무 사용과 **정부 기관**은 유료. [원문](https://docs.docker.com/subscription/desktop-license/). 약관 동의는 사용자가 직접 한다.

### 5.3 설치 절차 (사용자가 직접)

1. 작업 중인 문서를 저장한다.
2. PowerShell을 **관리자 권한으로** 열고 `wsl --install --no-distribution` ([옵션 문서](https://learn.microsoft.com/en-us/windows/wsl/basic-commands). 별도 Ubuntu는 설치하지 않음)
3. **재부팅**
4. 일반 PowerShell에서 `wsl --version`으로 2.1.5 이상 확인 (낮으면 `wsl --update`)
5. [Docker Desktop 설치 문서](https://docs.docker.com/desktop/setup/install/windows-install/)에서 설치 파일을 받아 실행. **사용자 단위 설치**(기본값, 설치에 관리자 권한 불필요), 백엔드 WSL 2
6. Docker Desktop을 실행해 약관에 동의 (자동 시작하지 않음)
7. `docker version`이 서버 정보까지 나오는지 확인 → 알려 주면 이어서 진행

`docker-users` 그룹은 WSL 2의 Linux 컨테이너에는 필요 없다.

### 5.4 로컬 설정

`supabase/config.jsonc`: 분석 기능을 끄고(Docker 2375 소켓을 열지 않음) Realtime·Studio·메일·Storage·Edge Runtime도 껐다. 풀러는 켰다. CLI 통계 전송은 명령에 `DO_NOT_TRACK=1`을 주어 끈다.
