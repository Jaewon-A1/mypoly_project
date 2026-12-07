// PostToolUse(Write|Edit): 수정한 파일 하나만 린트한다(빠른 검사). 이미 쓰인 뒤이므로 알려주기만 한다.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { block, readInput } from "./lib.ts";

const root = resolve(import.meta.dirname, "../..");
const file = (await readInput()).tool_input?.file_path ?? "";
const rel = relative(root, file);
const eslint = join(root, "node_modules/eslint/bin/eslint.js");

if (/\.(ts|tsx|mjs)$/.test(file) && rel && !rel.startsWith("..") && existsSync(eslint) && existsSync(file)) {
  const r = spawnSync(process.execPath, [eslint, "--no-warn-ignored", "--max-warnings", "0", file], {
    cwd: root,
    encoding: "utf8",
  });
  if (r.status !== 0) block(`ESLint 실패:\n${(r.stdout + r.stderr).slice(-3000)}`);
}
