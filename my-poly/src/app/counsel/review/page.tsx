import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { counselingEnabled } from "../../../server/features.ts";
import { regionOptions } from "../../../server/regions.ts";
import { ReviewScreen } from "./ReviewScreen.tsx";

export const metadata: Metadata = { title: "내 상황 확인" };

// 설정은 빌드가 아니라 요청 시점에 읽는다.
export const dynamic = "force-dynamic";

export default function ReviewPage() {
  if (!counselingEnabled()) notFound();
  return <ReviewScreen regions={regionOptions()} />;
}
