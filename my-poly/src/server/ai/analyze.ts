// 상황 분석 한 번의 처리. 서버에서도 전송 전 검사를 다시 하고, 하나라도 걸리면 호출하지 않는다.
import { GOALS } from "../../domain/config.ts";
import { CATEGORIES } from "../../domain/model/common.ts";
import { type Analysis, EXTRACTABLE } from "../../shared/counsel.ts";
import { aiTransfer, detectCrisis } from "../../shared/privacy/crisis.ts";
import { hasIdentifiers, removeSensitive } from "../../shared/privacy/redact.ts";
import { type AnalyzeRequest, ANALYZE_INSTRUCTION, type LlmProvider } from "./provider.ts";
import { validateAnalysis } from "./validate.ts";

export type AnalyzeFailure = "blocked" | "unsafe_input" | "timeout" | "provider_error" | "invalid_output";
export type AnalyzeOutcome = { ok: true; analysis: Analysis } | { ok: false; reason: AnalyzeFailure };

export type AnalyzeDeps = {
  provider: LlmProvider;
  regions: AnalyzeRequest["allowed"]["regions"];
  timeoutMs: number;
};

export function buildAnalyzeRequest(userText: string, regions: AnalyzeDeps["regions"]): AnalyzeRequest {
  return {
    instruction: ANALYZE_INSTRUCTION,
    allowed: { fields: EXTRACTABLE, categories: CATEGORIES, goals: GOALS, regions },
    userText,
  };
}

export async function analyze(userText: string, contextCleared: boolean, deps: AnalyzeDeps): Promise<AnalyzeOutcome> {
  const fail = (reason: AnalyzeFailure): AnalyzeOutcome => ({ ok: false, reason });
  try {
    const transfer = aiTransfer(detectCrisis(userText));
    if (transfer === "blocked" || (transfer === "held" && !contextCleared)) return fail("blocked");
    if (hasIdentifiers(userText) || removeSensitive(userText).kinds.length > 0) return fail("unsafe_input");
  } catch {
    return fail("unsafe_input");
  }

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let raw: unknown;
  try {
    raw = await Promise.race([
      deps.provider.analyze(buildAnalyzeRequest(userText, deps.regions), controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(new Error("timeout")); }, deps.timeoutMs);
      }),
    ]);
  } catch {
    // 오류 내용에는 입력이 섞일 수 있어 버린다.
    return fail(controller.signal.aborted ? "timeout" : "provider_error");
  } finally {
    clearTimeout(timer);
  }

  const analysis = validateAnalysis(raw, userText, new Set(deps.regions.map((r) => r.code)));
  // 추출한 것이 없어도 "결과 없음"이 아니다. 확인 화면에서 직접 묻는다 (AE-06).
  return analysis ? { ok: true, analysis } : fail("invalid_output");
}
