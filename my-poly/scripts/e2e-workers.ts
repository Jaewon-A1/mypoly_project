// 브라우저 시험의 동시 실행 수. 메모리가 모자라면 화면 대기 시간 초과가 난다 (docs/known-issues.md KI-59).
// 시험 범위와 제한 시간은 같다. E2E_WORKERS로 지정할 수 있다.
import { freemem } from "node:os";

export const e2eWorkers = (): number => Number(process.env.E2E_WORKERS) || (freemem() >= 4 * 1024 ** 3 ? 4 : 2);
