// RAC-11: 시험·초기화 대상 확인. 하나라도 확인하지 못하면 거절한다.
import { describe, expect, test } from "vitest";
import { type Facts, refusal } from "../../scripts/db/guard.ts";
import { adminUrl, TARGETS, targetFrom } from "../../scripts/db/target.ts";

const good: Facts = { url: adminUrl(TARGETS.test.dbPort), containerPort: TARGETS.test.dbPort, purpose: "test", hasSchema: true, dataKind: "mock" };

describe("RAC-11 시험 DB 확인", () => {
  test("RAC-11-1 표식이 있는 시험 DB와 갓 만든 빈 DB만 통과한다", () => {
    expect(refusal(good)).toBeNull();
    expect(refusal({ ...good, purpose: null, hasSchema: false, dataKind: null })).toBeNull();
  });
  test.each([
    ["개발 DB 주소", { url: adminUrl(TARGETS.dev.dbPort) }],
    ["외부 주소", { url: "postgresql://postgres@db.example.com:54324/postgres" }],
    ["주소 없음", { url: "" }],
    ["시험 컨테이너가 없음", { containerPort: null }],
    ["다른 컨테이너가 그 포트", { containerPort: TARGETS.dev.dbPort }],
    ["스키마는 있는데 표식 없음", { purpose: null }],
    ["표식이 다름", { purpose: "dev" }],
    ["실제 데이터", { dataKind: "real" }],
  ] as [string, Partial<Facts>][])("RAC-11-2 %s: 거절", (_name, change) => {
    expect(refusal({ ...good, ...change })).not.toBeNull();
  });
  test("RAC-11-3 알 수 없는 대상 이름은 개발 DB로 취급하지 않고 중단한다", () => {
    expect(targetFrom(undefined).name).toBe("dev");
    expect(targetFrom("test").dbPort).not.toBe(TARGETS.dev.dbPort);
    expect(() => targetFrom("prod")).toThrow();
  });
});
