// KI-51: DB 열 타입에서 실패할 값은 DB에 보내기 전에 표준 스키마가 거절한다 (오류 문장에 값이 남는다).
import { expect, test } from "vitest";
import { policySchema } from "../../src/domain/model/policy.ts";
import { mockPolicy } from "../helpers.ts";

test.each([
  ["programYear", 32767, 32768],
  ["round", 2147483647, 2147483648],
] as const)("%s는 열 타입의 범위 안이어야 한다", (field, inside, outside) => {
  const policy = mockPolicy("M08");
  expect(policySchema.safeParse({ ...policy, [field]: inside }).success).toBe(true);
  expect(policySchema.safeParse({ ...policy, [field]: outside }).success).toBe(false);
  expect(policySchema.safeParse({ ...policy, [field]: -outside - 1 }).success).toBe(false);
});

test("존재하지 않는 날짜와 형식이 아닌 날짜는 거절한다", () => {
  const policy = mockPolicy("M08");
  for (const verifiedAt of ["2026-02-30", "MARK", "2026-13-01"]) {
    expect(policySchema.safeParse({ ...policy, verifiedAt }).success, verifiedAt).toBe(false);
  }
});
