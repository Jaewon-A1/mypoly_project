// 검수 앱 실행. 항상 127.0.0.1에만 열고 로그인 관문을 거친다. 사용: npm run dev:admin [-- -p 3300], npm run start:admin
import { startAdmin } from "../admin/server/main.ts";
import { adminArgs } from "./admin-args.ts";

const { mode, port } = adminArgs(process.argv.slice(2));
Object.assign(process.env, { NODE_ENV: mode === "dev" ? "development" : "production" });
await startAdmin(mode, port);
