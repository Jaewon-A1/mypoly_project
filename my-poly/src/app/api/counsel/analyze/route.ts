import { mockProvider } from "../../../../server/ai/mockProvider.ts";
import { analyzeCounsel } from "../../../../server/counsel.ts";
import { regionOptions } from "../../../../server/regions.ts";
import { parseServerEnv } from "../../../../shared/env.ts";

export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return analyzeCounsel(request, {
    provider: mockProvider,
    regions: regionOptions().map(({ code, name, parent }) => ({ code, name, parent })),
    timeoutMs: 20_000,
    mockEnvironment: parseServerEnv(process.env).POLICY_REPOSITORY === "mock",
  });
}
