// 검수 앱의 유일한 쓰기 경로. 로그인·Origin·CSRF 확인은 admin/server/gate.ts가 먼저 한다.
import { NextResponse } from "next/server";
import { execute } from "../../../server/actions.ts";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const input: unknown = await request.json().catch(() => null);
  const result = await execute(input);
  return NextResponse.json(result, { status: result.status, headers: { "Cache-Control": "no-store" } });
}
