# MyPoly(마이폴리)

> 몰라서 놓치는 정책이 없도록.

개인의 상황과 조건에 맞는 청년 정책을 추천하는 웹 서비스입니다.

## 계획 중인 기능

- **빠른 정책 찾기:** 나이, 지역, 취업 상태 등을 선택해 조건 기반으로 매칭
- **AI 정책 상담 (핵심 기능, MVP 포함):** 상황과 고민을 자유롭게 쓰면 AI가 정리하고, 확인과 짧은 추가 질문을 거쳐 추천
- 신청 자격 검증은 규칙 기반으로 하고, 추천 근거와 공식 출처를 제공
- 외부 AI 전송은 동의한 경우에만. 동의하지 않아도 빠른 정책 찾기 이용 가능. 상담 원문과 기록은 저장하지 않음
- 안전 위기 상황에는 공식 긴급 연락처를 우선 안내

## 공개 배포 전 확인 사항

AI 제공업체의 데이터 처리 정책, 개인정보 국외 이전, 미성년자 관련 요건, 정책 데이터 이용 조건. 아직 검토 전입니다.

## 진행 상태

SDD(명세 주도 개발) 방식으로 진행합니다. 빠른 정책 찾기와 AI 상담 흐름을 **가상 데이터·가상 분석기**로 체험할 수 있습니다. 실제 정책이나 실제 AI가 아니며, 위기 대응 기능은 전문가 검토 전입니다.

| 단계 | 상태 |
|---|---|
| 1. Constitution | 초안 작성 |
| 2. Specify | 요구사항, 데이터 출처·구조, 매칭, AI 상담 명세 초안 작성 |
| 3. Plan | 디자인 방향 승인([Warm Intelligence](docs/design/README.md)), 시스템 설계 검토 중, 기술 스택 승인 대기 |
| 4. Tasks | Phase 1~5 작업 목록 작성 |
| 5. Implement | Phase 1~3 완료, Phase 4(가상 AI 상담) 검토 대기 |
| 6. Validate | 시작 전 |

## 개발 환경

| 도구 | 필요한 때 |
|---|---|
| Node 26 이상, Git | 항상 |
| Docker Desktop (WSL 2) | 로컬 DB. 개인·교육·소규모 사업자는 무료이며 그 밖은 [라이선스](https://docs.docker.com/subscription/desktop-license/) 확인 |
| Playwright Chromium | 브라우저 테스트 |

Supabase CLI와 DB 드라이버는 `npm install`에 포함됩니다. 클라우드 계정, `supabase login`, 인증키는 필요 없습니다.

```bash
npm install
npx playwright install chromium
```

### Mock 모드 (기본, Docker 불필요)

```bash
npm run dev             # http://localhost:3000 (AI 상담 꺼짐)
npm run dev:internal    # 가상 AI 상담까지 켠 내부 체험용. 공개 환경에서 쓰지 않음
npm run verify          # 타입·테스트·PGlite·린트·빌드·E2E·의존성
npm run build && npm run screenshots   # 360·768·1280 화면 캡처 → screenshots/
```

### 검수 앱 골격 (내부 전용)

```bash
npm run admin:set-password   # 처음 한 번. 터미널에서 직접 입력 (12자 이상)
npm run dev:admin      # http://127.0.0.2:3300  (공개 앱과 다른 주소: 관리자 쿠키 분리)
npm run build && npm run build:admin && npm run check:separation
```

가상 데이터의 검수·게시를 로컬 DB로 해 볼 수 있습니다. 사용법은 [검수 도구 안내](docs/admin-guide.md). 배포하지 않습니다. 비밀번호 검증값은 `%LOCALAPPDATA%\MyPoly\admin\`에 저장되며, 잊었으면 설정 명령을 다시 실행합니다. 쿠키가 섞이지 않게 공개 앱은 `localhost` 주소로 여세요.

### 로컬 DB 보안 (처음 한 번)

로컬 Supabase의 비밀번호는 **공개된 기본값**입니다. 가상 데이터만 넣습니다. 스크립트는 localhost 전용 Docker 네트워크를 지정하지만, Docker Desktop(Windows)에서는 포트가 모든 주소에 열리는 것을 확인했습니다. 그래서 **관리자 PowerShell**에서 차단 규칙을 한 번 추가해야 합니다. 내용을 읽고 직접 실행하세요.

```powershell
New-NetFirewallRule -DisplayName "MyPoly local Supabase block" -Direction Inbound -Action Block -Protocol TCP -LocalPort 54320-54329
# 되돌리기: Remove-NetFirewallRule -DisplayName "MyPoly local Supabase block"
```

`db:start`, `dev:db`, DB 테스트는 포트가 127.0.0.1에만 열렸거나 위 규칙이 있을 때만 진행합니다. 규칙이 실제로 외부 접속을 막는지는 같은 네트워크의 **다른 기기**에서 `http://<이 PC의 IP>:54321`이 열리지 않는지로 확인합니다. Windows가 아닌 OS에서 포트가 모든 주소에 열리면 스크립트가 중단합니다.

### DB 모드

Docker Desktop을 먼저 실행합니다. `npx supabase start`를 직접 쓰지 말고 아래 명령을 씁니다.

```bash
npm run db:start        # 로컬 Supabase 시작 (첫 실행은 이미지 내려받기로 오래 걸림)
npm run db:check        # 포트 노출 확인
npm run dev:db          # DB 모드 개발 서버. 읽기 전용 계정을 만들고 접속 정보를 파일에 남기지 않음
npm run db:stop         # 종료. 데이터는 Docker 볼륨에 남고 컨테이너 로그는 지워짐
```

직접 서버를 띄울 때의 환경변수는 `POLICY_REPOSITORY=db`와 `DATABASE_URL`(읽기 전용 계정)입니다. 값은 `.env.local`에만 두고 문서나 Git에 적지 않습니다.

### 실제 DB 테스트

> 자동 시험은 **시험 전용 DB**(`my-poly-test`)를 만들어 쓰고 지웁니다. 개발 DB는 건드리지 않습니다. 개발 DB를 비우는 명령은 `npm run db:reset-dev -- delete-dev-data`이며, `npx supabase db reset`·`stop --no-backup`을 직접 실행하면 확인 없이 지워집니다.

```bash
npm run test:supabase   # SQL·권한·로그·동시성·백업 복구
npm run test:e2e:db     # DB 모드 브라우저 테스트 (DB를 중간에 멈췄다 켬)
npm run test:e2e:admin  # 검수 도구 업무 흐름 (캡처: screenshots/admin/)
```

## 문서

- [개발 원칙](specs/constitution.md)
- [요구사항 명세](specs/requirements.md)
- [데이터 출처 명세](specs/data-sources.md)
- [데이터 구조 명세](specs/data-schema.md)
- [정책 매칭 명세](specs/matching-spec.md)
- [데이터 출처 권한·대체 전략](specs/data-source-fallback-spec.md)
- [정책 데이터 처리·검증 명세](specs/policy-processing-spec.md) · [온통청년 API 분석](docs/youth-policy-api-analysis.md)
- [AI 정책 상담 명세](specs/ai-counseling-spec.md)
- [Harness 운영 명세](specs/harness-spec.md)
- [진행 상황](docs/progress.md) · [의사결정](docs/decisions.md) · [알려진 문제](docs/known-issues.md)
- [AI 평가](evals/README.md)
- [구현 계획](specs/plan.md) · [아키텍처](specs/architecture.md) · [DB 설계](specs/database-design.md)
- [API 설계](specs/api-spec.md) · [AI 구조](specs/ai-architecture.md) · [보안 설계](specs/security-spec.md)
- [UI/UX 명세](specs/ui-ux-spec.md) · [디자인 시스템](specs/design-system.md) · [사용자 흐름](specs/user-flow.md) · [와이어프레임](specs/wireframes.md)
- [작업 목록](specs/tasks.md)
- [AI 구조화 명세](specs/ai-structuring-spec.md) · [Phase A](specs/phase-a-plan.md)
- [권한 원장](specs/rights-ledger-spec.md) · [정책 검수 시스템 설계](specs/review-system-spec.md) · [DB 검증 현황](docs/db-verification.md)
