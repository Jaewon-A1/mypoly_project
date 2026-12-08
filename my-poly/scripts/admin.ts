// 검수 앱 실행. 항상 127.0.0.1에만 연다. 사용: npm run dev:admin [-- -p 3300], npm run start:admin
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { adminArgs } from "./admin-args.ts";

const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const child = spawn(process.execPath, [next, ...adminArgs(process.argv.slice(2))], { stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 1));
