// 중복 제거와 출처 충돌 (data-schema 7·8절).
import { type Condition, type ConditionNode, leaves, type Policy } from "../domain/model/policy.ts";
import type { Registry } from "./registry.ts";

export type SourceRecord = { sourceId: string; policy: Policy };
export type Deduped = { policies: Policy[]; candidates: [string, string][] };

const norm = (s: string) => s.replace(/[\s·ㆍ()[\]-]/g, "").toLowerCase();

/** 자동 병합에 필요한 값이 모두 있을 때만 키를 만든다. */
function mergeKey(p: Policy): string | null {
  const regions = leaves(p.eligibility.required).flatMap((c) =>
    c.kind === "region" && c.value ? [c.value.scope === "nationwide" ? "nationwide" : c.value.regionCodes.join("+")] : [],
  );
  const parts = [
    norm(p.title), p.operatorName && norm(p.operatorName), regions.sort().join("/"),
    p.programYear, p.round, p.apply.start, p.apply.end,
  ];
  return parts.every((v) => v !== null && v !== "") ? parts.join("|") : null;
}

const signature = (list: Condition[]) =>
  JSON.stringify(list.map((c) => [c.constraintState, c.value ?? null]).sort());

function merge(base: Policy, other: Policy): Policy {
  const pick = (p: Policy, role: "required" | "exclusions", kind: Condition["kind"]) =>
    leaves(p.eligibility[role]).filter((c) => c.kind === kind);
  let conflicted = false;
  const mark = (role: "required" | "exclusions") => {
    const walk = (n: ConditionNode): ConditionNode => {
      if ("allOf" in n) return { allOf: n.allOf.map(walk) };
      if ("anyOf" in n) return { anyOf: n.anyOf.map(walk) };
      if (signature(pick(base, role, n.kind)) === signature(pick(other, role, n.kind))) return n;
      conflicted = true;
      return { ...n, anomaly: "conflict" };
    };
    return base.eligibility[role].map(walk);
  };
  const required = mark("required");
  const exclusions = mark("exclusions");
  // 한쪽에만 있는 조건 종류도 충돌이다.
  const kinds = (p: Policy) => leaves([...p.eligibility.required, ...p.eligibility.exclusions]).map((c) => c.kind).sort().join();
  const incomplete = conflicted || kinds(base) !== kinds(other);
  return {
    ...base,
    sourceRefs: [...base.sourceRefs, ...other.sourceRefs],
    anomaly: incomplete ? "conflict" : base.anomaly,
    eligibility: {
      ...base.eligibility, required, exclusions,
      completeness: incomplete ? "partial" : base.eligibility.completeness,
    },
  };
}

export function dedupe(records: SourceRecord[], registry: Registry): Deduped {
  // 1. 같은 출처의 같은 원본 ID는 갱신이다.
  const latest = new Map<string, SourceRecord>();
  for (const r of records) latest.set(`${r.sourceId}:${r.policy.sourceRefs[0]!.externalId}`, r);

  // 우선순위가 높은 출처를 기준으로 병합한다.
  const authority = (r: SourceRecord) => registry.get(r.sourceId)?.authority ?? 0;
  const ordered = [...latest.values()].sort((a, b) => authority(b) - authority(a) || a.policy.id.localeCompare(b.policy.id));

  // 2. 모든 항목이 일치할 때만 자동 병합한다. 원본 records는 바꾸지 않는다.
  const kept: { policy: Policy; key: string | null; sources: Set<string> }[] = [];
  for (const { sourceId, policy } of ordered) {
    const key = mergeKey(policy);
    const same = key ? kept.find((k) => k.key === key && !k.sources.has(sourceId)) : undefined;
    if (same) {
      same.policy = merge(same.policy, policy);
      same.sources.add(sourceId);
    } else {
      kept.push({ policy, key, sources: new Set([sourceId]) });
    }
  }

  // 3. 정책명이 같지만 병합하지 않은 것은 검수할 중복 후보다.
  const candidates: [string, string][] = [];
  kept.forEach((a, i) => {
    for (const b of kept.slice(i + 1)) {
      if (norm(a.policy.title) === norm(b.policy.title)) candidates.push([a.policy.id, b.policy.id]);
    }
  });
  return { policies: kept.map((k) => k.policy).sort((a, b) => a.id.localeCompare(b.id)), candidates };
}
