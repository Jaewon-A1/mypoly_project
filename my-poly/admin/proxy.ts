// 골격의 기본 거절. 인증은 아직 없다 (TK-602). 그래서 이 앱은 데이터를 읽거나 바꾸지 않는다.
import { NextResponse, type NextRequest } from "next/server";
import { rejectReason } from "./guard.ts";

export function proxy(request: NextRequest) {
  const status = rejectReason(request.method, request.headers.get("host"));
  return status ? new NextResponse(null, { status }) : NextResponse.next();
}
