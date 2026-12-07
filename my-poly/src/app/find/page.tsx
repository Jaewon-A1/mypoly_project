import type { Metadata } from "next";
import { regionOptions } from "../../server/regions.ts";
import { FindFlow } from "./FindFlow.tsx";

export const metadata: Metadata = { title: "빠른 정책 찾기" };

export default async function FindPage({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  // 주소에는 단계 번호만 담고 입력값은 담지 않는다.
  const step = Number((await searchParams).step);
  return <FindFlow regions={regionOptions()} initialStep={step >= 1 && step <= 4 ? step : 1} />;
}
