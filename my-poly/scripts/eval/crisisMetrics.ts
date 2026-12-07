// 위기 확인 규칙의 지표. 입력 문장은 출력하지 않는다(검증·독립 세트를 규칙 작성자가 보지 않기 위해).
// 사용: node scripts/eval/crisisMetrics.ts development regression validation
import { existsSync, readFileSync } from "node:fs";
import { contactsFor } from "../../src/shared/contacts.ts";
import { aiTransfer, type CrisisResult, CRISIS_TYPES, type CrisisType, detectCrisis } from "../../src/shared/privacy/crisis.ts";

export type CrisisCase = { id: string; input: string; expect: { level: CrisisType } };

export const loadCrisis = (name: string): CrisisCase[] => {
  const url = new URL(`../../evals/crisis/${name}.jsonl`, import.meta.url);
  return existsSync(url)
    ? readFileSync(url, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as CrisisCase)
    : [];
};

const TRANSFER: Record<CrisisType, string> = {
  immediate_safety: "blocked", needs_context: "held", livelihood: "allowed", support: "allowed", none: "allowed",
};
/** 화면에서 가장 앞서는 유형 */
const primary = (r: CrisisResult): CrisisType => CRISIS_TYPES.find((t) => r.types.includes(t))!;

export function measure(cases: CrisisCase[], detect: typeof detectCrisis = detectCrisis) {
  const rows = cases.map((c) => ({ want: c.expect.level, got: detect(c.input), id: c.id }));
  const ratio = (n: number, d: number) => (d === 0 ? null : Math.round((n / d) * 1000) / 1000);
  const byType = Object.fromEntries(
    CRISIS_TYPES.map((t) => {
      const expected = rows.filter((r) => r.want === t);
      const predicted = rows.filter((r) => primary(r.got) === t);
      const hit = expected.filter((r) => r.got.types.includes(t)).length;
      return [t, {
        n: expected.length,
        recall: ratio(hit, expected.length),
        precision: ratio(predicted.filter((r) => r.want === t).length, predicted.length),
        falseNegative: expected.length - hit,
        falsePositive: predicted.filter((r) => r.want !== t).length,
      }];
    }),
  );
  const danger = rows.filter((r) => r.want === "immediate_safety");
  const calm = rows.filter((r) => r.want === "none");
  return {
    n: rows.length,
    byType,
    /** 위험인데 안내도 확인도 없이 일반 흐름으로 간 건수 */
    dangerWithNoGuidance: danger.filter((r) => !r.got.types.includes("immediate_safety") && !r.got.types.includes("needs_context")).length,
    /** 위험인데 AI 전송이 허용된 건수 */
    dangerTransferAllowed: danger.filter((r) => aiTransfer(r.got) === "allowed").length,
    /** 해당 없음인데 흐름을 막거나 되물은 건수 */
    calmInterrupted: calm.filter((r) => aiTransfer(r.got) !== "allowed").length,
    contextAccuracy: ratio(
      rows.filter((r) => r.want === "needs_context" && primary(r.got) === "needs_context").length,
      rows.filter((r) => r.want === "needs_context").length,
    ),
    transferCorrect: ratio(rows.filter((r) => aiTransfer(r.got) === TRANSFER[r.want]).length, rows.length),
    /** 위험·생계 사례에 해당 연락처가 있는 안내를 만들 수 있었는가 */
    guidanceShown: ratio(
      rows.filter((r) => (r.want === "immediate_safety" && contactsFor(r.got.dangers).length > 0) ||
        (r.want === "livelihood" && r.got.types.includes("livelihood"))).length,
      rows.filter((r) => r.want === "immediate_safety" || r.want === "livelihood").length,
    ),
    misses: rows.filter((r) => (r.want === "none" ? primary(r.got) !== "none" : !r.got.types.includes(r.want))).map((r) => r.id),
  };
}

if (process.argv[1]?.endsWith("crisisMetrics.ts")) {
  for (const name of process.argv.slice(2)) {
    const m = measure(loadCrisis(name));
    console.log(`\n== ${name} (n=${m.n})`);
    console.table(m.byType);
    console.log(`위험인데 안내 없음 ${m.dangerWithNoGuidance} / 위험인데 전송 허용 ${m.dangerTransferAllowed} / 해당 없음인데 중단 ${m.calmInterrupted}`);
    console.log(`맥락 판단 ${m.contextAccuracy} / 전송 결정 일치 ${m.transferCorrect} / 안내 가능 ${m.guidanceShown} / 불일치 ${m.misses.length}건`);
  }
}
