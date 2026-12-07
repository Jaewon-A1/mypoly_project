import type { Metadata } from "next";
import { regionOptions } from "../../../server/regions.ts";
import { ReviewScreen } from "./ReviewScreen.tsx";

export const metadata: Metadata = { title: "내 상황 확인" };

export default function ReviewPage() {
  return <ReviewScreen regions={regionOptions()} />;
}
