// 골격 확인용 화면. 디자인은 정하지 않았다 (TK-600). 공통 데이터 모델을 가져와 쓸 수 있는지만 보여준다.
import { createMockAdapters, createMockRegistry } from "../../data/mock/index.ts";
import { policySchema } from "../../src/domain/model/policy.ts";
import { createMockRepository } from "../../src/server/repositories/mock.ts";

export const dynamic = "force-dynamic";

export default async function Home() {
  const { policies } = await createMockRepository(createMockAdapters(), createMockRegistry()).load();
  const valid = policies.filter((p) => policySchema.safeParse(p).success).length;
  return (
    <main data-app="MYPOLY_ADMIN_ONLY">
      <h1>MyPoly 검수 도구 골격</h1>
      <p><a href="/logout">로그아웃</a></p>
      <p>검수·수정·게시 기능은 없고, DB에 접속하지 않습니다.</p>
      <p>공통 모델 확인: 가상 정책 {policies.length}건 중 {valid}건이 스키마를 통과합니다.</p>
    </main>
  );
}
