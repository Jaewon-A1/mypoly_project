import { getPolicy } from "../../../../server/api.ts";
import { safely } from "../../../../server/safe.ts";
import { serverDeps } from "../../../../server/deps.ts";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return safely(async () => getPolicy((await params).id, serverDeps()));
}
