import { matchPolicies } from "../../../server/api.ts";
import { serverDeps } from "../../../server/deps.ts";

export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return matchPolicies(request, serverDeps());
}
