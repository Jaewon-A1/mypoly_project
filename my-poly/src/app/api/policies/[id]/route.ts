import { getPolicy } from "../../../../server/api.ts";
import { serverDeps } from "../../../../server/deps.ts";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return getPolicy((await params).id, serverDeps());
}
