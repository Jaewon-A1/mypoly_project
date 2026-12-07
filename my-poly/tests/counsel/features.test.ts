// AI 상담 Feature Flag: 기본 차단, 잘못된 값 차단, 공개 환경 차단, API 우회 불가.
import { describe, expect, test } from "vitest";
import { mockProvider } from "../../src/server/ai/mockProvider.ts";
import type { LlmProvider } from "../../src/server/ai/provider.ts";
import { analyzeCounsel } from "../../src/server/counsel.ts";
import { counselingEnabled, PUBLIC_COUNSELING_BLOCKS } from "../../src/server/features.ts";
import { regionOptions } from "../../src/server/regions.ts";
import { NOTICE_VERSION } from "../../src/shared/counsel.ts";

const on = { AI_COUNSELING_ENABLED: "true", APP_ENV: "internal" };

describe("Feature Flag", () => {
  test("설정이 없으면 꺼짐", () => expect(counselingEnabled({})).toBe(false));

  test("정확히 'true'와 'internal'만 인정한다", () => {
    expect(counselingEnabled(on)).toBe(true);
    for (const value of ["TRUE", "True", "1", "yes", " true", "true ", "", "false", undefined]) {
      expect(counselingEnabled({ ...on, AI_COUNSELING_ENABLED: value }), String(value)).toBe(false);
    }
    for (const APP_ENV of ["Internal", "dev", "production", "public", "", undefined]) {
      expect(counselingEnabled({ ...on, APP_ENV }), String(APP_ENV)).toBe(false);
    }
    expect(counselingEnabled({ ...on, POLICY_REPOSITORY: "supabase" })).toBe(false);
  });

  test("공개 환경은 KI-34와 전문가 검토가 남아 있어 어떤 값으로도 열리지 않는다", () => {
    expect(PUBLIC_COUNSELING_BLOCKS).toEqual({ crisisDetectionDefect: true, expertReviewMissing: true });
    expect(counselingEnabled({ AI_COUNSELING_ENABLED: "true" })).toBe(false);
  });

  test("꺼진 API는 어떤 요청에도 제공자를 부르지 않는다. 요청으로 우회할 수 없다", async () => {
    let calls = 0;
    const provider: LlmProvider = { ...mockProvider, analyze: async () => (calls++, "{}") };
    const deps = {
      provider, regions: regionOptions().map(({ code, name, parent }) => ({ code, name, parent })),
      timeoutMs: 50, mockEnvironment: true, enabled: false,
    };
    const body = { consent: true, noticeVersion: NOTICE_VERSION, text: "취업 준비 중이에요" };
    for (const [url, extra] of [
      ["http://t/api/counsel/analyze", {}],
      ["http://t/api/counsel/analyze?enabled=true&AI_COUNSELING_ENABLED=true", { enabled: true, APP_ENV: "internal" }],
    ] as const) {
      const res = await analyzeCounsel(
        new Request(url, {
          method: "POST",
          headers: { "x-ai-counseling-enabled": "true", cookie: "AI_COUNSELING_ENABLED=true" },
          body: JSON.stringify({ ...body, ...extra }),
        }),
        deps,
      );
      expect(res.status).toBe(503);
      expect((await res.json()).error.code).toBe("UNAVAILABLE");
    }
    expect(calls).toBe(0);
  });
});

describe("미리보기와 제공자 입력의 일치 (서버)", () => {
  test("받은 글을 바꾸지 않고 userText로 전달하며, 검사에 걸리면 부르지 않는다", async () => {
    const seen: string[] = [];
    const provider: LlmProvider = { ...mockProvider, analyze: async (r) => (seen.push(r.userText), "{}") };
    const deps = { provider, regions: [], timeoutMs: 50, mockEnvironment: true, enabled: true };
    const post = (text: string) =>
      analyzeCounsel(new Request("http://t", { method: "POST", body: JSON.stringify({ consent: true, noticeVersion: NOTICE_VERSION, text }) }), deps);
    const shown = "취업 준비 중이에요.\n연락은 [전화번호].";
    expect((await post(shown)).status).toBe(200);
    expect(seen).toEqual([shown]);
    // 화면 검사를 건너뛴 요청은 서버가 거절한다.
    expect((await post("기초수급자예요")).status).toBe(400);
    expect(seen).toHaveLength(1);
  });
});

