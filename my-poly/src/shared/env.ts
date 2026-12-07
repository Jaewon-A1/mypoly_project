// 서버 환경변수 검증. 값은 오류 메시지에 넣지 않는다.
import { z } from "zod";

const schema = z.object({
  // 수집·확인 작업에서만 필요하므로 선택 항목이다.
  YOUTH_POLICY_API_KEY: z.string().trim().min(1).optional(),
  // 실제 저장소는 Phase 5 승인 전까지 없다.
  POLICY_REPOSITORY: z.literal("mock").default("mock"),
});

export type ServerEnv = z.infer<typeof schema>;

export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const cleaned = Object.fromEntries(Object.entries(source).map(([k, v]) => [k, v === "" ? undefined : v]));
  const result = schema.safeParse(cleaned);
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((i) => i.path.join(".")))].join(", ");
    throw new Error(`환경변수 설정 오류: ${names}`);
  }
  return result.data;
}
