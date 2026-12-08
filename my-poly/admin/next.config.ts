// 로컬 전용 검수 앱 (specs/review-system-spec.md). 공개 서비스와 따로 빌드하며 배포하지 않는다.
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 개발 모드의 화면 갱신 요청을 관리자 주소에서 허용한다.
  allowedDevOrigins: ["127.0.0.2"],
  poweredByHeader: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "same-origin" },
        { key: "Cache-Control", value: "no-store" },
        // 외부 자원을 불러오지 않는다. 개발 모드의 도구만 eval이 필요하다.
        { key: "Content-Security-Policy", value: `default-src 'self'; script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'` },
      ],
    }];
  },
};

export default nextConfig;
