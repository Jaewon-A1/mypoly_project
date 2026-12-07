import type { Metadata } from "next";
import { regionOptions } from "../../server/regions.ts";
import { Results } from "./Results.tsx";

export const metadata: Metadata = { title: "추천 결과" };

export default function ResultsPage() {
  return <Results regions={regionOptions()} />;
}
