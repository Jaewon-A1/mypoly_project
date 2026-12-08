// 구조화 제공자의 인터페이스와 출력 스키마 (phase-a-plan SR-03·04). 모델에 매이지 않는다.
import { z } from "zod";
import { VALUE_SCHEMAS } from "../../domain/model/policy.ts";

export const SCHEMA_VERSION = "candidate-1";

type Kind = keyof typeof VALUE_SCHEMAS;
const kind = z.enum(Object.keys(VALUE_SCHEMAS) as [Kind, ...Kind[]]);
const quote = z.strictObject({ field: z.string().max(60), text: z.string().min(1).max(1000) });
const quotes = z.array(quote).max(20);

export const candidateNodeSchema = z.strictObject({
  id: z.string().min(1).max(40),
  parentId: z.string().max(40).nullable(),
  role: z.enum(["required", "exclusion", "preferred"]),
  type: z.enum(["all_of", "any_of", "condition"]),
  kind: kind.nullable(),
  constraintState: z.enum(["specified", "none", "text_only", "unknown"]).nullable(),
  valueJson: z.string().max(2000).nullable(),
  summary: z.string().max(500).nullable(),
  quotes,
  uncertainty: z.enum(["none", "ambiguous", "conflicting", "needs_external_notice"]),
});
export type CandidateNode = z.infer<typeof candidateNodeSchema>;

/** 검증 수준·검수·게시 항목은 없다. 모르는 항목이 있으면 전체를 거절한다. */
export const candidateSchema = z.strictObject({
  nodes: z.array(candidateNodeSchema).max(100),
  period: z.strictObject({
    type: z.enum(["fixed", "always", "closed", "unknown"]),
    start: z.iso.date().nullable(),
    end: z.iso.date().nullable(),
    earlyCloseQuote: quote.nullable(),
    quotes,
  }),
  benefit: quotes,
  applyMethod: quotes,
  unmatchedSentences: z.array(quote).max(200),
  suspicious: z.array(z.string().max(500)).max(50),
});
export type Candidate = z.infer<typeof candidateSchema>;

/** 보내는 것은 이것뿐이다. 내부 ID·출처 이름·링크는 넣지 않는다. */
export type ProviderInput = {
  policyRef: string;
  referenceDate: string;
  regionTable: { code: string; name: string }[];
  fields: { name: string; text: string }[];
};

export type StructuringProvider = {
  id: string;
  model: string;
  promptVersion: string;
  /** 원문이 이 프로세스 밖으로 나가는가. 그렇다면 ai_transfer 권한이 필요하다. */
  external: boolean;
  extract: (input: ProviderInput, signal: AbortSignal) => Promise<unknown>;
};

/** 잠시 뒤 다시 부르면 될 수 있는 오류 */
export class TransientError extends Error {}
