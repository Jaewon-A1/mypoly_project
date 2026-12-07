// 테스트 공통. 모든 프로필·정책은 가상이다.
import { policy as build, type PolicySpec } from "../data/mock/build.ts";
import { createMockAdapters, createMockRegistry } from "../data/mock/index.ts";
import { MOCK_MEDIAN_INCOME } from "../data/mock/medianIncome.ts";
import { MOCK_REGIONS } from "../data/mock/regions.ts";
import { evaluatePolicy, type MatchContext } from "../src/domain/match.ts";
import { policySchema, type Policy } from "../src/domain/model/policy.ts";
import { profileSchema, type Profile } from "../src/domain/model/profile.ts";
import { regionDirectory } from "../src/domain/region.ts";
import { createMockRepository } from "../src/server/repositories/mock.ts";
import type { z } from "zod";

export const TODAY = { date: "2026-12-07", time: "12:00" };
export const ctx: MatchContext = { regions: regionDirectory(MOCK_REGIONS), medianIncome: MOCK_MEDIAN_INCOME, now: TODAY };

/** 직접 입력해 확정한 값 */
export const f = <T>(value: T) => ({ status: "confirmed" as const, origin: "form" as const, value });

export type ProfileInput = z.input<typeof profileSchema>;
export const profile = (input: ProfileInput = {}): Profile => profileSchema.parse(input);

/** matching-spec 7절 공통 사용자: 만 25세, 경기도 안양시, 미취업, 관심 "일자리 및 취업" */
export const U1: ProfileInput = {
  age: f(25), residenceRegion: f("GG-ANYANG"), employmentStatus: f("not_working"), interests: ["jobs"],
};
export const u1 = (over: ProfileInput = {}) => profile({ ...U1, ...over });

export const policyOf = (spec: PolicySpec = {}, id = "P"): Policy => policySchema.parse(build(id, `시험 ${id}`, spec));
export const run = (p: Profile, spec: PolicySpec) => evaluatePolicy(p, policyOf(spec), ctx);

export const mockPolicies = () => createMockRepository(createMockAdapters(), createMockRegistry()).load().policies;
export const mockPolicy = (id: string): Policy => mockPolicies().find((p) => p.id === id)!;
