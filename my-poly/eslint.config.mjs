// eslint-config-next는 ESLint 10을 지원하지 않는 플러그인에 의존해 쓰지 않는다 (docs/known-issues.md KI-16).
import js from "@eslint/js";
import next from "@next/eslint-plugin-next";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/.next/**", "node_modules/**", "test-results/**", ".supabase-test/**", "screenshots/**", "playwright-report/**", "docs/**", "**/next-env.d.ts"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}", "admin/**/*.{ts,tsx}"],
    plugins: { "@next/next": next, "react-hooks": reactHooks },
    rules: {
      ...next.configs.recommended.rules,
      ...next.configs["core-web-vitals"].rules,
      ...reactHooks.configs.recommended.rules,
      // 서버·화면 코드에서 값을 기록하지 않는다 (security-spec 5절)
      "no-console": "error",
    },
  },
  // 검수 앱은 저장하지 않은 입력을 브라우저가 알리도록 일반 링크를 쓴다.
  { files: ["admin/**/*.{ts,tsx}"], rules: { "@next/next/no-html-link-for-pages": "off" } },
);
