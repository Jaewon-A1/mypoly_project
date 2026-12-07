// SC-01 메인 (D안).
import Link from "next/link";
import { CategoryTile } from "../components/Icon.tsx";
import { CATEGORIES } from "../domain/model/common.ts";
import { serverDeps } from "../server/deps.ts";
import { counselingEnabled } from "../server/features.ts";
import { CATEGORY_SHORT } from "../shared/find.ts";
import { ConsultStart } from "./ConsultStart.tsx";

// 상담 설정은 빌드가 아니라 요청 시점에 읽는다.
export const dynamic = "force-dynamic";

export default async function Home() {
  const counseling = counselingEnabled();
  const { status, policies } = await serverDeps().repository.load();
  const asOf = policies.map((p) => p.verifiedAt).sort().at(-1);
  return (
    <div className="page">
      <div className="pt-4 text-center">
        <h1 className="!text-[1.8125rem] !leading-[1.4] md:!text-[2.5rem]">몰라서 놓치는 정책이 없도록.</h1>
        <p className="mt-3 text-base text-text-muted">
          {counseling ? <>요즘 어떤 고민이 있어요?<br />상황을 알려 주면 함께 찾아볼게요.</> : "몇 가지만 고르면 상황에 맞는 정책을 함께 찾아볼게요."}
        </p>
      </div>
      {counseling && <ConsultStart />}
      {/* 상담이 꺼져 있으면 빠른 정책 찾기가 주 버튼이다 (ui-ux 2절). */}
      <Link href="/find" className={counseling ? "btn btn-secondary" : "btn"}>
        {counseling ? "선택만으로 빠른 정책 찾기" : "빠른 정책 찾기"}
      </Link>
      <section aria-labelledby="categories" className="mt-2 flex flex-col gap-3">
        <h2 id="categories">분야별로 둘러보기</h2>
        <ul className="grid list-none grid-cols-4 gap-x-2 gap-y-3 p-0 lg:grid-cols-8">
          {CATEGORIES.map((c) => (
            <li key={c} className="flex justify-center">
              <Link href={`/explore?category=${c}`} className="flex min-h-[80px] flex-col items-center gap-2 text-[0.8125rem] !text-text no-underline">
                <CategoryTile category={c} large />
                {CATEGORY_SHORT[c]}
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <p className="hint text-center">
        {status === "unavailable"
          ? "지금은 정책 정보를 불러올 수 없어요. 잠시 뒤 다시 확인해 주세요."
          : `지금은 가상 정책 ${policies.length}건(기준일 ${asOf ?? "확인 불가"})만 담겨 있어요. 실제 출처는 아직 연결하지 않았어요.`}
      </p>
    </div>
  );
}
