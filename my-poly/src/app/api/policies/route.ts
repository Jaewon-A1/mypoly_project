import { listPolicies } from "../../../server/api.ts";
import { serverDeps } from "../../../server/deps.ts";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return listPolicies(request, serverDeps());
}
