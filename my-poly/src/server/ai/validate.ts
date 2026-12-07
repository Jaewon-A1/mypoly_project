// AI 응답 검증 (ai-architecture 4절). 형식이 틀리면 전부 버리고, 값 하나가 틀리면 그 값만 버린다.
import { z } from "zod";
import { GOALS } from "../../domain/config.ts";
import { categorySchema } from "../../domain/model/common.ts";
import { profileSchema } from "../../domain/model/profile.ts";
import { type Analysis, EXTRACTABLE, type Extractable } from "../../shared/counsel.ts";

const text = z.string().max(200);
const need = z.union([categorySchema, z.strictObject({ category: categorySchema, quote: text.nullable().optional() })]);

/** 최상위에 모르는 키(판정, 링크 등)가 있으면 전체를 버린다. */
const outputSchema = z.strictObject({
  facts: z.array(z.strictObject({ field: z.string(), value: z.unknown(), quote: text, needsConfirmation: z.boolean().optional() })).max(30).default([]),
  conflicts: z.array(z.strictObject({ field: z.string(), options: z.array(z.strictObject({ value: z.unknown(), quote: text })).min(2).max(4) })).max(10).default([]),
  interests: z.array(categorySchema).max(8).default([]),
  goals: z.array(z.enum(GOALS)).max(GOALS.length).default([]),
  inferredNeeds: z.array(need).max(8).default([]),
  plannedChanges: z.array(z.enum(["resign", "graduate", "move_out", "start_business"])).max(4).default([]),
  concerns: z.array(z.string().max(20)).max(5).default([]),
});

const extractable = (field: string): field is Extractable => (EXTRACTABLE as readonly string[]).includes(field);

function validValue(field: Extractable, value: unknown, regions: ReadonlySet<string>): boolean {
  const parsed = profileSchema.safeParse({ [field]: { status: "unconfirmed", origin: "text", value } });
  if (!parsed.success || value === undefined) return false;
  return field !== "residenceRegion" || regions.has(value as string);
}

export function validateAnalysis(raw: unknown, input: string, regions: ReadonlySet<string>): Analysis | null {
  let data = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const parsed = outputSchema.safeParse(data);
  if (!parsed.success) return null;
  const o = parsed.data;

  // 근거 문구가 실제 입력에 있어야 하고, 나이는 그 문구에 같은 숫자가 있어야 한다 (AC-11-1, 11-3).
  const grounded = (field: Extractable, value: unknown, quote: string) =>
    quote.length > 0 && input.includes(quote) && validValue(field, value, regions) &&
    (field !== "age" || new RegExp(`(?<!\\d)${String(value)}(?!\\d|\\s*대)`).test(quote));

  const facts = o.facts.flatMap((f) =>
    extractable(f.field) && grounded(f.field, f.value, f.quote)
      ? [{ field: f.field, value: f.value, quote: f.quote, needsConfirmation: f.needsConfirmation ?? false }]
      : [],
  );
  const conflicts = o.conflicts.flatMap((c) => {
    const field = c.field;
    if (!extractable(field)) return [];
    const options = c.options.filter((x) => grounded(field, x.value, x.quote));
    return options.length >= 2 ? [{ field, options: options.map((x) => ({ value: x.value, quote: x.quote })) }] : [];
  });
  // 같은 항목이 두 값으로 오면 어느 쪽도 사실로 두지 않는다.
  const seen = new Map<string, string>();
  const clashing = new Set<string>();
  for (const f of facts) {
    const v = JSON.stringify(f.value);
    if (seen.has(f.field) && seen.get(f.field) !== v) clashing.add(f.field);
    seen.set(f.field, v);
  }
  const unique = [...new Map(facts.filter((f) => !clashing.has(f.field)).map((f) => [f.field, f])).values()];
  for (const field of clashing) {
    conflicts.push({ field: field as Extractable, options: facts.filter((f) => f.field === field).map((f) => ({ value: f.value, quote: f.quote })) });
  }

  return {
    facts: unique,
    conflicts,
    interests: [...new Set(o.interests)],
    goals: [...new Set(o.goals)],
    inferredNeeds: o.inferredNeeds.map((n) =>
      typeof n === "string"
        ? { category: n, quote: null }
        : { category: n.category, quote: n.quote && input.includes(n.quote) ? n.quote : null },
    ),
    plannedChanges: o.plannedChanges,
    concerns: o.concerns,
  };
}

const summarySchema = z.strictObject({ summary: z.string().min(1).max(200), mentionedPolicyIds: z.array(z.string()).max(10) });

/** 수치·링크·확정 표현이 있거나 전달하지 않은 정책을 말하면 버린다 (AC-13-2, 13-3). */
export function validateSummary(raw: unknown, policies: { id: string; title: string }[], allTitles: string[]): string | null {
  const parsed = summarySchema.safeParse(raw);
  if (!parsed.success) return null;
  const { summary, mentionedPolicyIds } = parsed.data;
  const given = new Set(policies.map((p) => p.id));
  if (!mentionedPolicyIds.every((id) => given.has(id))) return null;
  const bare = policies.reduce((s, p) => s.replaceAll(p.title, ""), summary);
  if (/\d|만\s?원|https?:|www\./.test(bare)) return null;
  if (/반드시|확실히|무조건|받을 수 있어요|받으실 수 있|선정|보장|자격이 (돼|됩|있어)/.test(bare)) return null;
  // "[가상]"처럼 정책 이름 형태인데 전달하지 않은 이름
  if (allTitles.some((t) => !policies.some((p) => p.title === t) && summary.includes(t))) return null;
  if (/\[가상\]/.test(bare)) return null;
  return summary;
}
