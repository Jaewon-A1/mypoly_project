// RAC-01: 관리자 앱과 공개 서비스의 분리, 골격의 기본 거절. 빌드·실행 검사는 scripts/checks/separation.ts.
import { dirname, join } from "node:path/posix";
import { expect, test } from "vitest";
import { rejectReason } from "../../admin/guard.ts";
import { adminArgs } from "../../scripts/admin-args.ts";
import { projectFiles } from "../../scripts/checks/files.ts";

test("RAC-01-3 공개 서비스 코드는 admin/을 가져오지 않는다", () => {
  const imports = projectFiles()
    .filter((f) => /^src\/.*\.(ts|tsx)$/.test(f.path))
    .flatMap((f) => [...f.content.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map((m) => [f.path, m[1]!] as const));
  expect(imports.length).toBeGreaterThan(50);
  expect(imports.filter(([path, spec]) => (spec.startsWith(".") ? join(dirname(path), spec) : spec).startsWith("admin/"))).toEqual([]);
});

test("RAC-01-2 127.0.0.1이 아닌 Host와 쓰기 요청을 거절한다", () => {
  expect(rejectReason("GET", "127.0.0.1:3300")).toBeNull();
  for (const host of [null, "localhost:3300", "evil.example:3300", "127.0.0.1.evil.example:3300", "192.168.10.7:3300"]) {
    expect(rejectReason("GET", host), String(host)).toBe(403);
  }
  for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) expect(rejectReason(method, "127.0.0.1:3300"), method).toBe(405);
});

test("실행 인자로 여는 주소를 바꿀 수 없다", () => {
  expect(adminArgs(["dev"])).toEqual(["dev", "admin", "-H", "127.0.0.1", "-p", "3300"]);
  for (const args of [["dev", "-H", "0.0.0.0"], ["start", "--hostname", "0.0.0.0"], ["start", "-p", "3300", "-H", "0.0.0.0"], ["build"]]) {
    expect(() => adminArgs(args), args.join(" ")).toThrow();
  }
});
