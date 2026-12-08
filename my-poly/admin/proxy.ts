// 2차 방어. 1차는 admin/server/gate.ts의 로그인 확인이다. 이 앱에는 아직 데이터를 읽거나 바꾸는 기능이 없다.
import { NextResponse, type NextRequest } from "next/server";
import { GATE_HEADER, GATE_SECRET_ENV, rejectReason } from "./guard.ts";

export function proxy(request: NextRequest) {
  const status = rejectReason(request.method, request.headers.get("host"), request.headers.get(GATE_HEADER), process.env[GATE_SECRET_ENV], request.nextUrl.pathname);
  return status ? new NextResponse(null, { status }) : NextResponse.next();
}
