import { mockProvider } from "../../../../server/ai/mockProvider.ts";
import { analyzeCounsel } from "../../../../server/counsel.ts";
import { counselingEnabled } from "../../../../server/features.ts";
import { regionOptions } from "../../../../server/regions.ts";
import { safely } from "../../../../server/safe.ts";
import { parseServerEnv } from "../../../../shared/env.ts";

export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return safely(() => analyzeCounsel(request, {
    provider: mockProvider,
    regions: regionOptions().map(({ code, name, parent }) => ({ code, name, parent })),
    timeoutMs: 20_000,
    enabled: counselingEnabled(),
    mockEnvironment: parseServerEnv(process.env).POLICY_REPOSITORY === "mock",
  }));
}
