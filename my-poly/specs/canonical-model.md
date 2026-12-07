# Specify: MyPoly 표준 데이터 구조

> 상태: 구현됨, 사용자 검토 대기 (D-47, D-48). **(제안)** 표시 값은 결정 전이다.
> 최종 수정: 2026-12-07
> 코드: `src/domain/model/` / 관련: [data-schema.md](data-schema.md), [matching-spec.md](matching-spec.md)

어떤 출처의 코드 체계에도 맞추지 않는다. 외부 데이터는 출처별 Adapter가 이 구조로 바꾼다. 필드의 정확한 정의는 코드의 Zod 스키마가 원본이며, [data-schema.md](data-schema.md)의 논리 구조를 따른다.

```mermaid
flowchart LR
  S["출처 원본"] --> A["출처별 Adapter<br/>(+코드 대응표)"] --> C["표준 정책<br/>(Policy)"] --> E["매칭 엔진"]
  R["출처 등록부<br/>(권한)"] -.-> A
  U["사용자 입력"] --> P["표준 프로필<br/>(Profile)"] --> E
```

## 1. 값의 상태

| 구분 | 표현 | 판정에서 |
|---|---|---|
| 미확인 ("잘 모르겠어요") | 프로필 `status: unknown` | 추가 확인 필요 |
| 응답하지 않음 | `status: skipped` | 추가 확인 필요, 다시 묻지 않음 |
| 해당 없음 | `status: not_applicable` | 추가 확인 필요, 다시 묻지 않음 |
| 확인 전 / 충돌 | `unconfirmed` / `conflict` | 쓰지 않음 |
| 소득 없음 | 확정 값 `{min:0, max:0}` | 0원으로 비교 |
| 제한 없음 | 정책 조건 `constraintState: none` | 해당 조건 없음 |
| 정보 없음 / 서술형 | `unknown` / `text_only` | 추가 확인 필요 |

## 2. 프로필

| 개념 | 필드 | 값 |
|---|---|---|
| 취업 상태 | `employmentStatus` | 일함 / 일하지 않음 |
| 근로 형태 (복수) | `workTypes[]` | 정규, 기간제, 단시간, 일용, 프리랜서, 자영업, 농어업 |
| 구직 여부 / 창업 준비 | `jobSeeking`, `startupPreparing` | 예/아니요 |
| 학력 | `highestEducation` | 고졸 미만, 고졸, 전문대졸, 대졸, 대학원졸 |
| 학적 상태 / 학교급 | `enrollmentStatus`, `enrollmentLevel` | 재학·휴학·졸업 예정·다니지 않음 / 고교·대학·대학원 |
| 개인 소득 / 가구 소득 | `personalIncome`, `householdIncome` | 원 단위 구간 + 기간(월/연) |
| 가구원 수 | `householdSize` | |
| 건강보험료 / 자산 | `healthInsuranceMonthly`, `assets` | 원 (자산은 개인) |
| 거주·근무·학교·사업장 지역 | `residenceRegion`, `workplaceRegion`, `schoolRegion`, `businessRegion` | MyPoly 지역 코드 |
| 기타 | `age`, `residenceMonths`, `householdType`, `maritalStatus`, `housingType`, `ownsNoHome` | |
| 관심 분야 / 목표 / 추론한 지원 필요 / 예정 변화 | `interests`, `goals`, `inferredNeeds`, `plannedChanges` | 정해진 목록만 (자유 문자열 없음) |
| 민감정보 | `sensitive` | 직접 답변(`origin: answer`)만 확정 |

겹칠 수 있는 상태는 각각의 필드다. 재학하며 아르바이트하고 구직하는 사람을 한 선택지로 강제하지 않는다.

## 3. 정책·자격 조건·검증

- **정책:** data-schema 2절 항목 + `isMock`, `type`, `audience`, `delivery`, `openToOtherRegionsFrom`, `regionSignal`(판정에 쓰지 않음), `anomaly`, `review`.
- **자격:** `required`, `exclusions`(조건 트리 `allOf`/`anyOf`), `preferences`(판정 제외), `completeness`.
- **조건 종류:** age, region(4가지 기준), employment, education, income(금액·중위소득 비율·건보료), asset, household, housing, other(민감 조건).
- **조건의 속성:** `constraintState`, `structuredBy`, `verificationLevel` 0~4, `meaningConfirmed`, `assumed`, `anomaly`, `evidence[]`(출처·필드·인용·해시).
- **판정에 쓰는 조건:** 이상·가정 없음 + (L4 또는 뜻이 확인된 L1). L2·L3는 쓰지 않는다.
- `completeness: complete`는 검수 완료 + 모든 조건 L4일 때만 스키마를 통과한다.

## 4. 출처와 권한

`Source { id, isMock, enabled(기본 false), authority(1~3), permissions{collect, store, process, ai_transfer, publish, commercial} }`. 각 권한은 `allowed / conflicting / unconfirmed / forbidden`이며 `allowed`에는 근거와 확인일이 필수다.

## 5. 입력 선택지 (제안)

화면 문구 초안은 `src/domain/options.ts`. 모든 선택 항목에 "잘 모르겠어요"(unknown)와 "응답하지 않을게요"(skipped)를 둔다.

**소득 구간 (D-50):** 소득 없음 / 100만 미만 / 100~200 / 200~300 / 300~400 / 400~500 / 500만 이상 (이상~미만). 개인·가구를 별도 질문한다.

- **월평균 세전 소득**으로 묻는다 (D-50).
- 정책 조건의 산정 기준(`taxBasis`)이 세후·소득인정액이면 비교하지 않고 추가 확인 필요다.
- 연소득 조건은 월 구간으로 추정하지 않고 추가 확인 필요다.
- 구간이 기준에 걸치면 추가 확인 필요다.

## 6. 기준 중위소득

`{ official, source, rows[{year, householdSize, monthlyAmount}] }`. 조건의 `year`와 사용자 `householdSize`가 모두 일치하는 행이 있어야 계산한다. `official: false`인 표는 가상 정책에만 적용한다. **공식 고시 값은 아직 등록하지 않았다.**

## 7. 온통청년 코드 대응 (제안, **승인 보류 — D-51**)

표: `src/ingestion/sources/youthcenter/codeMap.ts`. 승인 전(`CODE_MAP_APPROVED = false`)에는 변환한 조건을 `assumed`로 두어 판정에 쓰지 않는다.

| 확인이 필요한 대응 | 쟁점 |
|---|---|
| 재직자 → 일함 | 프리랜서·자영업자 포함 여부 |
| 미취업자 → 일하지 않음 | 단시간 근로자·구직 활동 요건 |
| (예비)창업자 → 창업 준비 | 이미 창업한 사람 포함 여부 |
| 대학 재학 → 재학·휴학 | 휴학생 포함 여부 |
| 대학 졸업 → 전문대졸·대졸 | 전문대 포함 여부 |

지역 코드 대응표는 공식 행정구역 코드 확보 전이라 비어 있다. `data/mock/regions.ts`는 표본이다.

## 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-12-07 | Phase 2 구현에 맞춰 작성 |
| 2026-12-07 | 소득 기준 확정(D-50), 코드 대응 승인 보류(D-51) |
