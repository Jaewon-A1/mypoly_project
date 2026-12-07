// "AI 분석 요청"을 눌렀을 때 다음 단계를 정한다. 전송 전의 순수 판단이다.
import { MAX_TEXT } from "./counsel.ts";
import { aiTransfer, type CrisisResult, detectCrisis } from "./privacy/crisis.ts";

export type Plan =
  | { step: "empty" | "too_long" | "check_failed" }
  | { step: "safety" | "context" | "consent"; crisis: CrisisResult };

export function planRequest(text: string, detect: typeof detectCrisis = detectCrisis): Plan {
  if (!text.trim()) return { step: "empty" };
  let crisis: CrisisResult;
  try {
    crisis = detect(text);
  } catch {
    // 검사를 못 하면 보내지 않는다 (AE-10).
    return { step: "check_failed" };
  }
  // 길이 초과여도 안전 안내가 먼저다.
  if (aiTransfer(crisis) === "blocked") return { step: "safety", crisis };
  if (text.length > MAX_TEXT) return { step: "too_long" };
  return { step: aiTransfer(crisis) === "held" ? "context" : "consent", crisis };
}
