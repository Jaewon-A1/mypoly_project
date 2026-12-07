# DB 검증 현황과 실제 연결 계획

> 기준일: 2026-12-07. 설계는 [specs/database-design.md](../specs/database-design.md) 8절.
> 5절은 2026-12-07에 공식 문서로 확인했다. 4절의 드라이버 비교는 설치·문서 확인 전의 사전 지식이다.

## 1. 검증 수준

| 수준 | 상태 | 범위 |
|---|---|---|
| 정적 SQL 검토 | 실행 (`tests/db/schema.test.ts`) | 글자 검사 |
| 메모리 저장소 | 실행 (`tests/db/repository.test.ts`) | 행 변환, 저장소 판단 |
| **PGlite SQL 실행** | 실행 (`npm run test:db`) | Migration, Seed, 제약, 트리거, 역할·RLS, 저장소·매칭 |
| **로컬 Supabase** | 실행 (`npm run test:supabase`) | PostgreSQL 17.12. PGlite 테스트 전체와 `local.supabase.test.ts` (2.1) |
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
| S-6 | **안 함.** 스키마를 API에 노출하지 않아 로그인 사용자 토큰은 시험하지 않음 |
| S-7 | 확인. 로그인 계정 `mypoly_app`은 공개 뷰만 읽음. `reset role` 뒤에도 원본 테이블·쓰기·역할 상승 거절 |
| S-8 | 부분. 트랜잭션 모드 풀러로 동시 읽기 20건, 잠금 시 5초 제한. 동시 쓰기는 안 함 |
| S-9 | 확인, **주의.** 제약 위반 시 DB 로그에 행 전체 값과 SQL 문이 남음 (KI-51) |
| S-10 | 안 함 |

빌드한 서버(`POLICY_REPOSITORY=db`)로 수동 확인: 49건 표시 → 게시 권한 철회 시 48건 → DB 중단 시 안내 문구와 503 → 재시작 후 49건. HTTP 응답만 확인했고 브라우저 화면 검사(E2E)는 Mock 저장소 기준이다.

로컬 스택은 DB·API·풀러 포트를 **모든 네트워크 인터페이스**에 열고 비밀번호가 기본값이다. 가상 데이터만 넣고, 쓰지 않을 때는 `npx supabase stop`.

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
