// V-08 인수 기준·시나리오 추적. 테스트 파일에 ID가 적혀 있는지만 센다. 충족을 증명하지 않는다.
import { projectFiles } from "./files.ts";

const files = projectFiles();
const read = (path: string) => files.find((f) => f.path === path)?.content ?? "";
// 주석에 적힌 ID는 세지 않고 test() 제목과 평가 사례를 도는 test.each의 사례만 센다.
const titles = files
  .filter((f) => /^tests\/.*\.(test|spec)\.ts$/.test(f.path))
  .flatMap((f) => [...f.content.matchAll(/^\s*test\(\s*(["'`])(.*?)\1/gm)].map((m) => m[2]!));
const tests = titles.join("\n");

const groups: [string, string[]][] = [
  ["인수 기준(AC)", [...read("specs/requirements.md").matchAll(/^- (AC-\d\d-\d+):/gm)].map((m) => m[1]!)],
  ["매칭 시나리오(T)", [...read("specs/matching-spec.md").matchAll(/^\| (T-\d+) /gm)].map((m) => m[1]!)],
];

for (const [name, ids] of groups) {
  // 앞에 글자가 붙은 다른 체계(검수 도구의 RAC·RT)는 세지 않는다.
  const covered = ids.filter((id) => new RegExp(`(?<![A-Z])${id}(?!\\d)`).test(tests));
  const missing = ids.filter((id) => !covered.includes(id));
  console.log(`${name}: 테스트에 연결 ${covered.length} / 전체 ${ids.length}`);
  console.log(`  연결 없음: ${missing.join(", ") || "-"}`);
}
