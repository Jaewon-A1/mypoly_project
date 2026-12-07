// 지역 비교 (data-schema 4.4, matching 2.6). 지역 목록은 데이터로 받고 개수를 가정하지 않는다.
export type Region = {
  code: string;
  name: string;
  level: "sido" | "sigungu" | "district";
  parent: string | null;
  /** 폐지된 옛 지역만: 현재 어느 지역을 완전히(contains) 또는 일부(partial) 이어받았는지 */
  successors?: { code: string; relation: "contains" | "partial" }[];
};
export type RegionDirectory = ReadonlyMap<string, Region>;

export const regionDirectory = (list: Region[]): RegionDirectory => new Map(list.map((r) => [r.code, r]));

/** 자기 자신과 모든 상위 지역 */
export function lineage(dir: RegionDirectory, code: string): string[] {
  const out: string[] = [];
  for (let c: string | null = code; c && !out.includes(c); c = dir.get(c)?.parent ?? null) out.push(c);
  return out;
}

export type RegionMatch = { state: "met" | "unmet" | "needs_check"; viaLegacy: boolean };

function matchOne(dir: RegionDirectory, user: string, target: string): RegionMatch {
  const t = dir.get(target);
  const no = { viaLegacy: false };
  if (!t || !dir.has(user)) return { state: "needs_check", ...no };
  const mine = lineage(dir, user);
  if (mine.includes(target)) return { state: "met", ...no };
  if (t.successors) {
    const hit = t.successors.find((s) => mine.includes(s.code));
    if (hit) return { state: hit.relation === "contains" ? "met" : "needs_check", viaLegacy: true };
    // 사용자가 상위 지역만 입력해 옛 범위와 겹치는지 알 수 없다.
    const overlaps = t.successors.some((s) => lineage(dir, s.code).includes(user));
    return { state: overlaps ? "needs_check" : "unmet", viaLegacy: true };
  }
  return { state: lineage(dir, target).includes(user) ? "needs_check" : "unmet", ...no };
}

/** 대상 지역 중 하나라도 해당하면 충족. 대응표에 없는 코드가 섞이면 미충족을 확정하지 않는다. */
export function matchRegion(dir: RegionDirectory, user: string, targets: string[]): RegionMatch {
  const results = targets.map((t) => matchOne(dir, user, t));
  return (
    results.find((r) => r.state === "met") ??
    results.find((r) => r.state === "needs_check") ?? { state: "unmet", viaLegacy: results.some((r) => r.viaLegacy) }
  );
}

export function unknownRegionCodes(dir: RegionDirectory, codes: string[]): string[] {
  return codes.filter((c) => !dir.has(c));
}
