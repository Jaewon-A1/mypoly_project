// Stop: 빠른 검사가 실패하면 한 번 되돌려 보낸다. 반복 중이면 더 막지 않고 실패 상태를 알린다.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { block, readInput } from "./lib.ts";

const root = resolve(import.meta.dirname, "../..");
const input = await readInput();

if (existsSync(join(root, "node_modules"))) {
  const r = spawnSync(process.execPath, [join(root, "scripts/verify.ts"), "quick"], { cwd: root, encoding: "utf8" });
  if (r.status !== 0) {
    const tail = (r.stdout + r.stderr).slice(-3000);
    if (input.stop_hook_active) {
      console.log(JSON.stringify({ systemMessage: "verify:quick이 여전히 실패합니다. 완료로 보지 마세요." }));
    } else {
      block(`verify:quick 실패. 승인 범위에서 고치고, 고칠 수 없으면 실패를 그대로 보고하세요.\n${tail}`);
    }
  }
}
