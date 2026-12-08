# Specify: 최신 이용 권한 기록(원장)

> 상태: 형식·검증 코드와 가상 데이터 시험 완료. **실제 보관 경로와 운영 절차는 사용자 확인 전**
> 최종 수정: 2026-12-08
> 기준: [data-source-fallback-spec](data-source-fallback-spec.md), [db-verification 3.1](../docs/db-verification.md) / 코드: `scripts/db/ledger.ts`, `scripts/db/recovery.ts` / KI-56

DB를 백업에서 복구하면 그 뒤의 철회·삭제가 사라진다. 그래서 **최신 권한의 기준은 DB 밖의 원장**이며(D-90), 원장을 확인할 수 없으면 공개하지 않는다.

## 1. 형식 (JSON)

```json
{
  "sha256": "<ledger의 해시>",
  "ledger": {
    "format": 1,
    "revision": 3,
    "updatedOn": "2026-12-08",
    "updatedByRole": "rights-owner",
    "sources": [{
      "id": "MOCK-A",
      "enabled": true,
      "permissions": {
        "collect": { "status": "allowed", "basis": "EV-0001", "checkedOn": "2026-12-08", "changedOn": "2026-12-08", "revokedOn": null },
        "store": {}, "process": {}, "ai_transfer": {}, "publish": {}, "commercial": {}
      },
      "deletions": [{
        "scope": "all", "dueBasis": "immediate", "requestedOn": "2026-12-08", "dueOn": "2026-12-08",
        "requestedByRole": "rights-owner", "approvedByRole": "approver", "approvedOn": "2026-12-08"
      }]
    }]
  }
}
```

(`store` 등은 줄여 썼으며 실제 파일에는 같은 항목을 모두 적는다.)

| 요청 항목 | 필드 |
|---|---|
| 출처 식별자 | `id` |
| 수집·저장·가공·외부 AI 전송·사용자 공개·상업 이용 | `permissions`의 `collect·store·process·ai_transfer·publish·commercial` (6개 모두 필수) |
| 상태 | `allowed / conflicting / unconfirmed / forbidden` |
| 확인일·변경일·철회일 | `checkedOn`, `changedOn`, `revokedOn` |
| 판단 근거 | `basis`: 근거 자료의 식별 이름. 답변·약관 원문은 넣지 않음 |
| 삭제 의무·기한 | `deletions[]`. 없으면 빈 배열 |
| 기록 개정 번호 | `revision` (1부터 1씩) |

`allowed`는 근거와 확인일이 있고 철회일이 없어야 한다. 승인 전 삭제 의무가 있으면 그 출처는 켜지 않는다.

**넣지 않는 것:** API 키, DB 비밀번호·접속 문자열, 사용자 정보, 담당자 이름·연락처. 저장 때 형식 검사로 거절하지만 모든 경우를 잡지는 못한다.

## 2. 근거 자료

원장과 별도 폴더에 두고 `EV-0001` 같은 이름으로 참조한다 (제안). 기관 답변에는 담당자 개인정보가 있을 수 있어 저장소에 넣지 않는다.

## 3. 무결성과 갱신

| 항목 | 방식 | 한계 |
|---|---|---|
| 손상·잘림 | 해시와 스키마 검사. 실패하면 읽지 않음 | 해시까지 다시 계산한 **고의 변조는 못 막음** |
| 누락 | 파일이 없으면 오류 | |
| 옛 파일로 되돌아감 | 이력·백업에 더 새 개정이 있으면 오류 | 본파일·이력·백업이 **모두** 옛것이면 알 수 없음 |
| 원자적 갱신 | 임시 파일 → `fsync` → 이름 바꾸기 | 이력 기록 후 본파일 교체 전에 멈추면 읽기가 거절됨. 이력의 최신 파일을 사람이 본파일로 복사 |
| 동시 갱신 | 다음 번호만 저장, 이력 파일은 덮어쓰지 않음 | |
| 변경 이력 | `<파일>.history/r<번호>.json` | 지우지 못하게 막지는 않음 |
| 별도 백업 | 저장 때 두 번째 경로에도 기록 | 경로를 줘야 함 |
| 접근 권한 | 사용자 프로필 안, 본인만 읽고 쓰기 | **코드가 Windows 권한을 설정·확인하지 않음.** 사용자가 설정 |

저장소 안의 경로와 상대 경로는 거절한다.

## 4. DB와의 일관성

| 함수 | 하는 일 |
|---|---|
| `checkConsistency` | DB가 원장보다 열려 있거나 권한 값이 다른 출처, 삭제 안 된 출처를 찾음 |
| `blockMismatched` | 그 출처를 끔 (닫는 방향만) |
| `quarantine` | 전부 끔. 원장을 읽지 못할 때 |
| `applyLedger` | 복구 뒤: 전부 끔 → 권한 재적용·승인된 삭제 → 원장이 허용한 출처만 켬 (한 트랜잭션) |

**자동 실행은 없다.** 서비스는 원장을 읽지 않으며, 사람이 실행해야 한다. 실행 도구(CLI)도 아직 없다.

## 5. 운영 절차 (제안, 확정 전)

1. 권한이 바뀌면 **원장을 먼저** 고치고(새 개정), 그다음 DB에 적용한 뒤 일관성 검사.
2. 철회는 DB에서 먼저 꺼도 된다(닫는 방향). 그래도 같은 날 원장에 기록한다.
3. 서비스 시작·배포 전, 복구 후에 일관성 검사. 불일치나 원장 오류면 공개하지 않는다.
4. 삭제 기한은 매주 확인한다 (알림 자동화 없음).

## 6. 확정할 것

| ID | 질문 | 권장안 |
|---|---|---|
| LQ-1 | 보관 경로 | `%LOCALAPPDATA%\MyPoly\rights\rights-ledger.json` |
| LQ-2 | 별도 백업 위치 | 다른 물리 디스크나 암호화 USB. 클라우드 동기화 폴더는 외부 서비스라 따로 판단 |
| LQ-3 | 갱신·승인 담당 | 1인 운영이면 본인. 요청과 승인의 분리는 불가능함을 기록 |
| LQ-4 | 배포 환경이 생기면 일관성 검사를 어디서 돌리는가 | 배포 설계 때 |

## 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-12-08 | 초안 작성, 가상 데이터 검증 |
