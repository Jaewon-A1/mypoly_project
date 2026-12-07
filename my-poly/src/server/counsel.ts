// POST /api/counsel/analyze. 요청 본문과 응답을 저장하거나 기록하지 않는다.
import { z } from "zod";
import { MAX_TEXT, NOTICE_VERSION } from "../shared/counsel.ts";
import { SAFETY_REVIEW } from "../shared/privacy/crisis.ts";
import { analyze, type AnalyzeDeps, type AnalyzeFailure } from "./ai/analyze.ts";
import { MAX_BODY_BYTES } from "./api.ts";

export type CounselDeps = AnalyzeDeps & {
  /** 서버의 기능 설정 (features.ts) */
  enabled: boolean;
  /** 가상 데이터로만 동작하는 개발 환경인가 */
  mockEnvironment: boolean;
};

const ERRORS = {
  VALIDATION_FAILED: [400, "입력 형식을 확인해 주세요.", false],
  CONSENT_REQUIRED: [403, "처리 안내를 확인하고 동의해 주세요.", false],
  TOO_LONG: [413, "글은 2,000자까지 보낼 수 있어요.", false],
  BLOCKED: [403, "지금 내용은 분석에 보내지 않아요.", false],
  UNSAFE_INPUT: [400, "보내기 전 검사를 통과하지 못해 분석하지 않았어요.", false],
  AI_UNAVAILABLE: [502, "지금은 상황 정리가 어려워요.", true],
  AI_INVALID_OUTPUT: [502, "정리 결과를 확인할 수 없어 사용하지 않았어요.", true],
  UNAVAILABLE: [503, "이 기능은 지금 사용할 수 없어요.", false],
} as const;

const FAILURE: Record<AnalyzeFailure, keyof typeof ERRORS> = {
  blocked: "BLOCKED", unsafe_input: "UNSAFE_INPUT", timeout: "AI_UNAVAILABLE", provider_error: "AI_UNAVAILABLE",
  invalid_output: "AI_INVALID_OUTPUT",
};

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
function fail(code: keyof typeof ERRORS): Response {
  const [status, message, retryable] = ERRORS[code];
  return json({ error: { code, message, retryable } }, status);
}

const bodySchema = z.strictObject({
  consent: z.literal(true),
  noticeVersion: z.literal(NOTICE_VERSION),
  text: z.string().trim().min(1),
  /** 맥락 확인 질문에 위험하지 않다고 답했는가 */
  contextCleared: z.boolean().default(false),
});

export async function analyzeCounsel(request: Request, deps: CounselDeps): Promise<Response> {
  // 꺼져 있으면 본문도 읽지 않는다.
  if (!deps.enabled) return fail("UNAVAILABLE");
  // 전문가 검토 전의 위기 대응은 실제 사용자 대상 환경에서 열지 않는다. 외부 AI 연동은 승인 전이다.
  if (!deps.mockEnvironment && !SAFETY_REVIEW.expertReviewed) return fail("UNAVAILABLE");
  if (deps.provider.external) return fail("UNAVAILABLE");

  const raw = await request.text();
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) return fail("TOO_LONG");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return fail("VALIDATION_FAILED");
  }
  const consent = parsed as { consent?: unknown; noticeVersion?: unknown } | null;
  if (consent?.consent !== true || consent.noticeVersion !== NOTICE_VERSION) return fail("CONSENT_REQUIRED");
  const body = bodySchema.safeParse(parsed);
  if (!body.success) return fail("VALIDATION_FAILED");
  if (body.data.text.length > MAX_TEXT) return fail("TOO_LONG");

  const outcome = await analyze(body.data.text, body.data.contextCleared, deps);
  return outcome.ok ? json({ analysis: outcome.analysis, mock: true }) : fail(FAILURE[outcome.reason]);
}
