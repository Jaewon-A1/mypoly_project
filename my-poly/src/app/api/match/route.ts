import { matchPolicies } from "../../../server/api.ts";
import { safely } from "../../../server/safe.ts";
import { serverDeps } from "../../../server/deps.ts";

export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return safely(() => matchPolicies(request, serverDeps()));
}
