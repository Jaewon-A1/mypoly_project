// 원문 문서의 검증·정규화·해시 (phase-a-plan SR-01). 지금은 가상 원문만 다룬다.
import { createHash } from "node:crypto";
import { z } from "zod";
import { categorySchema, httpUrlSchema } from "../../domain/model/common.ts";
import { squash } from "../../domain/text.ts";

/** 항목 길이 상한. 넘으면 자르지 않고 거절한다 (자르면 조건이 빠진다). */
export const FIELD_LIMIT = 8000;

export const documentSchema = z.strictObject({
  sourceId: z.string().min(1).max(40),
  externalId: z.string().regex(/^[A-Za-z0-9._-]{1,60}$/),
  title: z.string().min(1).max(200),
  /** 분야는 입력이 정한다. AI가 추측하지 않는다. */
  category: categorySchema,
  sourceUrl: httpUrlSchema,
  collectedAt: z.iso.date(),
  fields: z.record(z.string().min(1).max(60), z.string().min(1).max(FIELD_LIMIT)).refine((f) => Object.keys(f).length > 0 && Object.keys(f).length <= 40, "항목 수"),
});
export type SourceDocument = z.infer<typeof documentSchema>;

// 공개된 기관 대표번호와 금액은 남기고, 개인에게 닿는 형식만 가린다.
const PERSONAL: [RegExp, string][] = [
  [/(?<!\d)\d{6}\s?-\s?[1-4]\d{6}(?!\d)/g, "[등록번호]"],
  [/(?<!\d)01[016789][ .-]?\d{3,4}[ .-]?\d{4}(?!\d)/g, "[휴대전화]"],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[이메일]"],
];
const redact = (text: string) => PERSONAL.reduce((out, [pattern, label]) => out.replace(pattern, label), text);

export type NormalizedDocument = SourceDocument & { hash: string };

/** 줄 나눔은 남기고(항목 구분의 단서) 줄 안의 공백만 정리한다. 해시는 의미 없는 차이에 흔들리지 않게 만든다. */
export function normalize(input: unknown): NormalizedDocument {
  const doc = documentSchema.parse(input);
  const clean = (text: string) => redact(text.normalize("NFC")).split(/\r?\n/).map((line) => line.replace(/[ \t\f\v]+/g, " ").trim()).filter(Boolean).join("\n");
  const fields = Object.fromEntries(Object.keys(doc.fields).sort().map((k) => [k, clean(doc.fields[k]!)]));
  const title = clean(doc.title);
  const hash = createHash("sha256").update(JSON.stringify([title, Object.entries(fields).map(([k, v]) => [k, squash(v)])])).digest("hex");
  return { ...doc, title, fields, hash };
}

export type Span = { field: string; text: string; start: number; end: number };

/** 인용문의 위치. 모델이 준 위치는 믿지 않고 원문에서 직접 찾는다. 없으면 null */
export function locate(doc: NormalizedDocument, field: string, quote: string): Span | null {
  const start = doc.fields[field]?.indexOf(quote) ?? -1;
  return quote && start >= 0 ? { field, text: quote, start, end: start + quote.length } : null;
}
