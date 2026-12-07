// 서버가 정하는 기능 상태. 클라이언트의 어떤 값도 읽지 않는다.
import { SAFETY_REVIEW } from "../shared/privacy/crisis.ts";

/** 공개 환경에서 상담을 막는 조건. 해제는 근거를 남기고 코드로만 한다 (docs/release-checklist.md). */
export const PUBLIC_COUNSELING_BLOCKS = {
  /** KI-34 위기 탐지 미탐 */
  crisisDetectionDefect: true,
  expertReviewMissing: !SAFETY_REVIEW.expertReviewed,
} as const;

type Env = Record<string, string | undefined>;

/**
 * AI 상담을 열 것인가. 값이 없거나 정확히 일치하지 않으면 닫는다.
 * 가상 체험은 AI_COUNSELING_ENABLED=true 와 APP_ENV=internal 이 모두 필요하다.
 * APP_ENV가 없으면 공개 환경으로 보며, 공개 차단 조건이 남아 있는 한 열리지 않는다.
 */
export function counselingEnabled(env: Env = process.env): boolean {
  if (env.AI_COUNSELING_ENABLED !== "true") return false;
  if ((env.POLICY_REPOSITORY || "mock") !== "mock") return false;
  if (env.APP_ENV === "internal") return true;
  return !Object.values(PUBLIC_COUNSELING_BLOCKS).some(Boolean);
}
