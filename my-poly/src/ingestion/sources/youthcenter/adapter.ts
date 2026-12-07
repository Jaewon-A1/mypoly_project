// 온통청년 변환 결과(중간 형식) → MyPoly 표준 구조. 실제 호출·수집은 승인 전이라 fetch가 없다 (TK-501).
import { createHash } from "node:crypto";
import { type Category, CATEGORY_LABEL } from "../../../domain/model/common.ts";
import { type ConditionInput, type ConditionNode, conditionSchema, type Policy, policySchema } from "../../../domain/model/policy.ts";
import { type Condition as RawCondition, detectNotices, type NormalizedPolicy } from "../../normalize.ts";
import { CODE_MAP_APPROVED, EDUCATION_MAP, EMPLOYMENT_MAP, MARITAL_MAP } from "./codeMap.ts";

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

function categoryOf(label: string): Category {
  const found = (Object.keys(CATEGORY_LABEL) as Category[]).find((k) => CATEGORY_LABEL[k] === label);
  return found ?? "etc";
}

const CODE_KINDS = { employment: EMPLOYMENT_MAP, education: EDUCATION_MAP, household: MARITAL_MAP } as const;

function toNode(raw: RawCondition, index: number): ConditionNode {
  const id = `S01-${index}`;
  const kind = raw.kind === "residence" ? "region" : raw.kind === "exclusion" ? "other" : raw.kind;
  const evidence = raw.originalText
    ? [{ sourceId: "S01", sourceField: raw.kind, quote: raw.originalText, sourceHash: hash(raw.originalText) }]
    : [];
  const make = (extra: Partial<ConditionInput>, suffix = "") =>
    conditionSchema.parse({
      id: id + suffix, kind, originalText: raw.originalText, structuredBy: "source", verificationLevel: 1,
      evidence, constraintState: "unknown", ...extra,
    });

  if (raw.constraintState === "none" && evidence.length) return make({ constraintState: "none", meaningConfirmed: true });
  if (raw.constraintState === "text_only") return make({ constraintState: "text_only" });
  const allowed = (raw.value as { allowed?: string[] } | undefined)?.allowed;
  const table = CODE_KINDS[kind as keyof typeof CODE_KINDS] as Record<string, unknown> | undefined;
  if (raw.constraintState === "specified" && allowed && table) {
    // 대응이 정해지지 않은 값이 하나라도 있으면 허용 목록이 불완전하므로 비교하지 않는다.
    if (!allowed.every((a) => a in table)) return make({ constraintState: "text_only" });
    const options = allowed.map((a, i) =>
      make(
        {
          constraintState: "specified", value: table[a] as never,
          meaningConfirmed: CODE_MAP_APPROVED, assumed: !CODE_MAP_APPROVED,
        },
        `-${i}`,
      ),
    );
    return options.length === 1 ? options[0]! : { anyOf: options };
  }
  // 값은 있지만 표준 구조로 옮길 대응이 없는 경우
  if (raw.constraintState === "specified") return make({ constraintState: "text_only" });
  // 연령·지역(D-33)과 그 밖의 값은 판정에 쓸 수 없는 상태로 둔다.
  return make({ assumed: raw.assumed ?? false });
}

export type RegionCodeMap = Record<string, string>;

/** 게시할 수 없는 기록은 null. regionMap(출처 코드 → 표준 코드)은 공식 코드 자료 확보 전이라 기본이 빈 표다. */
export function toCanonical(n: NormalizedPolicy, collectedAt: string, regionMap: RegionCodeMap = {}): Policy | null {
  if (n.publishState !== "published" || !n.sourceUrl) return null;
  const signals = n.conditions.flatMap((c) => (c.value as { regionSignal?: string[] } | undefined)?.regionSignal ?? []);
  const nodes = n.conditions.map((c, i) => ({ node: toNode(c, i), exclusion: c.kind === "exclusion" }));
  const result = policySchema.safeParse({
    id: `S01-${n.externalId}`,
    isMock: false,
    title: n.title,
    summary: n.summary,
    benefitText: n.benefitText,
    categoryPrimary: categoryOf(n.categoryPrimary),
    regionSignal: [...new Set(signals.flatMap((s) => regionMap[s] ?? []))],
    apply: {
      periodType: n.applyPeriod.type, start: n.applyPeriod.start, end: n.applyPeriod.end, text: n.applyPeriod.text,
      ...detectNotices(`${n.applyPeriod.text ?? ""} ${n.applyMethod ?? ""}`),
    },
    applyMethod: n.applyMethod,
    documents: n.documents,
    operatorName: n.operatorName ?? n.supervisorName,
    contact: n.contact,
    sourceUrl: n.sourceUrl,
    applyUrl: n.applyUrl,
    sourceRefs: [{ sourceId: "S01", externalId: n.externalId }],
    collectedAt,
    verifiedAt: collectedAt,
    eligibility: {
      completeness: "partial",
      required: nodes.filter((x) => !x.exclusion).map((x) => x.node),
      exclusions: nodes.filter((x) => x.exclusion).map((x) => x.node),
    },
    review: { status: "not_reviewed" },
  });
  return result.success ? result.data : null;
}
