import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

export const ROOT = resolve(import.meta.dirname, "../..");

/** 추적 중이거나 커밋될 수 있는 텍스트 파일 */
export function projectFiles(): { path: string; content: string }[] {
  const out = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], { cwd: ROOT, maxBuffer: 1e8 });
  return out
    .toString()
    .split("\0")
    .filter((p) => p && !/\.(png|jpe?g|webp|ico|woff2?|ttf)$/i.test(p) && p !== "package-lock.json")
    .flatMap((path) => {
      try {
        const full = join(ROOT, path);
        return statSync(full).size > 1_000_000 ? [] : [{ path, content: readFileSync(full, "utf8") }];
      } catch {
        return []; // 삭제된 파일
      }
    });
}
