import type { Metadata } from "next";
import { Counsel } from "./Counsel.tsx";

export const metadata: Metadata = { title: "AI 정책 상담 (가상 분석)" };

export default function CounselPage() {
  return <Counsel />;
}
