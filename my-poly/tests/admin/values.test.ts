// RAC-14: 입력칸과 저장 형식(JSON)의 뜻이 같다. 모든 가상 조건과 경계값으로 확인한다.
import { describe, expect, test } from "vitest";
import { describeValue, fieldsFor, fromForm, toForm } from "../../admin/values.ts";
import { createMockAdapters, createMockRegistry } from "../../data/mock/index.ts";
import { MOCK_REGIONS } from "../../data/mock/regions.ts";
import { type ConditionKind, leaves, VALUE_SCHEMAS } from "../../src/domain/model/policy.ts";
import { createMockRepository } from "../../src/server/repositories/mock.ts";

const regions = Object.fromEntries(MOCK_REGIONS.map((r) => [r.code, r.name]));
const roundTrip = (kind: ConditionKind, value: unknown) => {
  const fields = fieldsFor(kind, regions);
  const form = toForm(fields, value);
  if (!form) return null;
  const text = fromForm(fields, form);
  return text ? VALUE_SCHEMAS[kind].parse(JSON.parse(text)) : null;
};

test("RAC-14-1 모든 가상 조건의 값이 입력칸을 거쳐도 그대로다", () => {
  const conditions = createMockRepository(createMockAdapters(), createMockRegistry()).load().policies
    .flatMap((p) => leaves([...p.eligibility.required, ...p.eligibility.exclusions])).filter((c) => c.value);
  expect(conditions.length).toBeGreaterThan(50);
  expect(new Set(conditions.map((c) => c.kind)).size).toBeGreaterThanOrEqual(7);
  for (const c of conditions) expect(roundTrip(c.kind, c.value), c.id).toEqual(VALUE_SCHEMAS[c.kind].parse(c.value));
});

describe("RAC-14-2 0, 미지정, 아니요, 포함 여부를 구분한다", () => {
  test.each([
    ["age", { min: 0, max: 34 }],
    ["income", { basis: "personal", method: "amount", max: 0, period: "monthly" }],
    ["income", { basis: "household", method: "median_ratio", min: 50, minInclusive: false, max: 150, maxInclusive: false, year: 2026 }],
    ["employment", { jobSeeking: false }],
    ["housing", { noHome: false }],
    ["region", { basis: "workplace", scope: "nationwide" }],
    ["region", { basis: "residence", scope: "restricted", regionCodes: ["GG-ANYANG", "GG"], minResidenceMonths: 6 }],
    ["asset", { basis: "household", max: 0 }],
  ] as [ConditionKind, object][])("%s %j", (kind, value) => {
    expect(roundTrip(kind, value)).toEqual(VALUE_SCHEMAS[kind].parse(value));
  });
  test("아무것도 적지 않으면 값 없음이고, 0은 값이다", () => {
    const fields = fieldsFor("age", regions);
    expect(fromForm(fields, toForm(fields, null)!)).toBe("");
    expect(fromForm(fields, { ...toForm(fields, null)!, min: "0" })).toContain('"min":0');
  });
});

test("RAC-14-3 입력칸으로 옮길 수 없는 값은 바꾸지 않고 고급 편집으로 남긴다", () => {
  for (const [kind, value] of [
    ["age", { min: 19, note: "추가 항목" }],
    ["region", { basis: "residence", scope: "restricted", regionCodes: ["UNKNOWN-CODE"] }],
    ["income", { basis: "personal", method: "amount", max: 1.5, period: "monthly" }],
    ["housing", { types: ["monthly_rent", "monthly_rent"] }],
  ] as [string, object][]) {
    expect(toForm(fieldsFor(kind, regions), value), JSON.stringify(value)).toBeNull();
    expect(describeValue(kind, value, "specified", regions)).toBe(JSON.stringify(value));
  }
});

test("RAC-14-4 숫자가 아닌 입력은 조용히 버리지 않고 거절된다", () => {
  const fields = fieldsFor("age", regions);
  const text = fromForm(fields, { ...toForm(fields, null)!, min: "열아홉" });
  expect(VALUE_SCHEMAS.age.safeParse(JSON.parse(text)).success).toBe(false);
});

test("우리말 설명: 제한 없음·정보 없음·값 없음을 구분한다", () => {
  expect(describeValue("age", null, "none", regions)).toContain("제한 없음");
  expect(describeValue("age", null, "unknown", regions)).toContain("제한이 없다는 뜻이 아님");
  expect(describeValue("age", null, "text_only", regions)).toContain("확인 필요");
  expect(describeValue("age", { min: 19, max: 34, basis: "full_age" }, "specified", regions)).toBe("만 나이 19세 이상 34세 이하");
  expect(describeValue("income", { basis: "personal", method: "amount", max: 2_000_000, period: "monthly", maxInclusive: false, minInclusive: true, taxBasis: "pre_tax" }, "specified", regions)).toBe("개인 월 소득 200만 원 미만");
});
