import type { Metadata } from "next";
import { CATEGORIES, type Category } from "../../domain/model/common.ts";
import { regionOptions } from "../../server/regions.ts";
import { Explore } from "./Explore.tsx";

export const metadata: Metadata = { title: "분야별 정책" };

export default async function ExplorePage({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  const raw = (await searchParams).category;
  const category = CATEGORIES.includes(raw as Category) ? (raw as Category) : "";
  return <Explore key={category} regions={regionOptions()} initialCategory={category} />;
}
