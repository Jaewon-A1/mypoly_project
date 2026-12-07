import type { Metadata } from "next";
import { Detail } from "./Detail.tsx";

export const metadata: Metadata = { title: "정책 상세" };

export default async function PolicyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Detail key={id} id={id} />;
}
