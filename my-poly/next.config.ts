import type { NextConfig } from "next";

// CSP는 화면 구현 때 함께 정한다 (security-spec S-09, 아직 미적용).
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // 개발 서버가 AGENTS.md 같은 에이전트 지침 파일을 만들지 않게 한다. 프로젝트 지침은 CLAUDE.md가 원본이다.
  agentRules: false,
  experimental: { agentUpgrade: false },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
