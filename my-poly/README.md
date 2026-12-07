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

Node 26 이상. 외부 서비스나 인증키 없이 실행됩니다.

```bash
npm install
npx playwright install chromium
npm run dev        # http://localhost:3000 (AI 상담 꺼짐)
npm run dev:internal   # 가상 AI 상담까지 켠 내부 체험용
npm run verify     # 전체 검사
npm run build && npm run screenshots   # 360·768·1280 화면 캡처 → screenshots/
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
