import { listPolicies } from "../../../server/api.ts";
import { safely } from "../../../server/safe.ts";
import { serverDeps } from "../../../server/deps.ts";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return safely(() => listPolicies(request, serverDeps()));
}
