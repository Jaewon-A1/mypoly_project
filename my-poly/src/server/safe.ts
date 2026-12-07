// 처리하지 못한 예외를 감싼다. 프레임워크가 오류 내용(입력이 섞일 수 있음)을 기록하지 않도록
// 내용 없이 일반 오류만 돌려준다 (KI-39).
export async function safely(handle: () => Response | Promise<Response>): Promise<Response> {
  try {
    return await handle();
  } catch {
    return Response.json(
      { error: { code: "INTERNAL", message: "처리하지 못했어요. 잠시 후 다시 시도해 주세요.", retryable: true } },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
