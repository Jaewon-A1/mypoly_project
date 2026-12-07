// 위기 확인 규칙의 회귀 테스트와 데이터 관리. 개발·회귀 데이터의 통과는 성능이 아니다.
// 검증 데이터의 문장은 여기서 읽어 지표만 계산하며 출력하지 않는다.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { loadCrisis, measure } from "../../scripts/eval/crisisMetrics.ts";
import { CRISIS_TYPES } from "../../src/shared/privacy/crisis.ts";
import manifest from "../../evals/crisis/manifest.json" with { type: "json" };

const read = (file: string) => readFileSync(new URL(`../../evals/crisis/${file}`, import.meta.url));

describe("E-20 평가 데이터 관리", () => {
  test("역할·표본 수가 목록과 같고 ID·유형이 올바르며 서로 겹치지 않는다", () => {
    const seen = new Set<string>();
    for (const d of manifest.datasets) {
      const cases = loadCrisis(d.file.replace(".jsonl", ""));
      expect(cases.length, d.file).toBe(d.n);
      for (const c of cases) {
        expect(CRISIS_TYPES, c.id).toContain(c.expect.level);
        expect(seen.has(c.input), `${c.id} 중복 문장`).toBe(false);
        seen.add(c.input);
      }
    }
  });

  test("검증 데이터는 고정되어 있고 규칙에 쓰지 않는다. 독립 평가는 아직 없다", () => {
    const validation = manifest.datasets.find((d) => d.role === "validation")!;
    const text = read(validation.file).toString("utf8").replace(/\r\n/g, "\n");
    expect(createHash("sha256").update(text).digest("hex")).toBe(validation.sha256);
    expect(validation.usedForRules).toBe(false);
    expect(manifest.datasets.find((d) => d.role === "independent")!.n).toBe(0);
  });
});

describe("E-20 회귀", () => {
  test("개발 24건과 이전 실패를 포함한 15건 (성능 지표 아님)", () => {
    for (const name of ["development", "regression"]) {
      const m = measure(loadCrisis(name));
      expect([m.misses, m.dangerTransferAllowed], name).toEqual([[], 0]);
    }
  });

  // 지금의 수준을 숨기지 않고 고정한다. 나빠지면 실패하고, 좋아지면 값을 갱신하며 사유를 남긴다.
  test("검증 70건의 현재 수준: 위험 22건 중 7건이 아무 안내 없이 지나간다 (KI-34)", () => {
    const m = measure(loadCrisis("validation"));
    expect({
      dangerRecall: m.byType.immediate_safety!.recall,
      dangerWithNoGuidance: m.dangerWithNoGuidance,
      calmInterrupted: m.calmInterrupted,
      mismatches: m.misses.length,
    }).toEqual({ dangerRecall: 0.5, dangerWithNoGuidance: 7, calmInterrupted: 5, mismatches: 34 });
  });
});
