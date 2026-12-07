// 직접 도움 요청 화면. 정적 페이지라 서버 처리나 입력 없이 열린다.
import type { Metadata } from "next";
import Link from "next/link";
import { HelpContent } from "../../components/HelpContent.tsx";

export const metadata: Metadata = { title: "도움받을 곳" };

export default function HelpPage() {
  return (
    <div className="page">
      <h1>지금 바로 도움받을 수 있는 곳</h1>
      <HelpContent />
      <Link className="btn btn-secondary" href="/">정책 찾기로 돌아가기</Link>
    </div>
  );
}
