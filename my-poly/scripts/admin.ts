// 검수 앱 실행. 항상 127.0.0.1에만 열고 로그인 관문을 거친다. 사용: npm run dev:admin [-- -p 3300], npm run start:admin
// 로컬 Supabase가 켜져 있으면(`npm run db:start`) 검수 계정과 가상 시연 데이터를 준비한다.
import { startAdmin } from "../admin/server/main.ts";
import { adminArgs } from "./admin-args.ts";
import { loadReviewDemo, reviewerUrl } from "./db/review.ts";

const { mode, port } = adminArgs(process.argv.slice(2));
Object.assign(process.env, { NODE_ENV: mode === "dev" ? "development" : "production" });
if (!process.env.REVIEW_DATABASE_URL) {
  try {
    await loadReviewDemo();
    process.env.REVIEW_DATABASE_URL = await reviewerUrl();
  } catch {
    process.stdout.write("로컬 DB에 연결하지 못했습니다. `npm run db:start` 후 다시 실행하세요. 화면에는 연결 오류가 표시됩니다.\n");
  }
}
await startAdmin(mode, port);
