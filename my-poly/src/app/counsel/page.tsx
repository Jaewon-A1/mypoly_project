import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { counselingEnabled } from "../../server/features.ts";
import { Counsel } from "./Counsel.tsx";

export const metadata: Metadata = { title: "AI 정책 상담 (가상 분석)" };

// 설정은 빌드가 아니라 요청 시점에 읽는다.
export const dynamic = "force-dynamic";

export default function CounselPage() {
  if (!counselingEnabled()) notFound();
  return <Counsel />;
}
