// 검수 업무 전체 흐름과 예외 상황 (RT 시나리오). 가상 데이터, 실제 로컬 DB.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { ADMIN_URL } from "../../scripts/db/local.ts";
import { container } from "../../scripts/db/target.ts";

const PUBLIC = "http://localhost:3311";
const CONTAINER = container("db");
const SHOTS = "screenshots/admin";
const TITLE = "[가상] 청년 면접 준비 지원 (게시 전)";
const PUBLIC_MISSING = "정책을 찾을 수 없어요";

test.describe.configure({ mode: "serial" });
mkdirSync(SHOTS, { recursive: true });

let context: BrowserContext;
let page: Page;
const errors: string[] = [];

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext({ viewport: { width: 1280, height: 800 }, baseURL: "http://127.0.0.2:3310" });
  page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    // 일부러 만든 4xx·5xx 응답의 브라우저 기본 메시지는 제외한다.
    if (m.type() === "error" && !/Failed to load resource|Server Components render/.test(m.text())) errors.push(m.text());
  });
});
test.afterAll(async () => {
  execFileSync("docker", ["start", CONTAINER]);
  await context.close();
});

async function sql(query: string) {
  const client = new pg.Client({ connectionString: ADMIN_URL });
  await client.connect();
  try {
    return (await client.query(query)).rows;
  } finally {
    await client.end();
  }
}
const form = (name: string, target = page) => target.getByRole("form", { name, exact: true });
const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
async function axe(name: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), name).toEqual([]);
}
/** 전체 검수의 확인 항목을 모두 표시한다. */
async function checkAll() {
  const boxes = form("전체 검수 완료").locator('input[type="checkbox"][required]');
  await expect(boxes).toHaveCount(11);
  for (const box of await boxes.all()) await box.check();
}
async function ok(name: string, button: string, text: string, check: string[] = []) {
  const target = form(name);
  for (const label of check) await target.getByLabel(label).check();
  await target.getByRole("button", { name: button }).click();
  await expect(page.locator("#flash")).toContainText(text);
}
/** 공개 앱(다른 호스트 이름)에서 보이는 제목. 없으면 null */
async function publicTitle(id: string): Promise<string | null> {
  const viewer = await context.newPage();
  try {
    await viewer.goto(`${PUBLIC}/policies/${id}`);
    const heading = viewer.getByRole("heading", { level: 1 });
    // 불러오는 동안의 임시 제목이 바뀔 때까지 기다린다.
    await expect(heading).not.toHaveText("정책 상세", { timeout: 20_000 });
    const text = await heading.innerText();
    return text === PUBLIC_MISSING ? null : text;
  } finally {
    await viewer.close();
  }
}
const apiStatus = (action: object, token?: string) => page.evaluate(async ({ action, token }) => {
  const csrf = token ?? document.querySelector<HTMLMetaElement>('meta[name="mypoly-csrf"]')!.content;
  return (await fetch("/api/action", { method: "POST", headers: { "content-type": "application/json", "x-csrf-token": csrf }, body: JSON.stringify(action) })).status;
}, { action, token });

test("RT-01 로그인 전에는 아무것도 열리지 않고, 공개 서비스에는 관리자 경로가 없다", async ({ request }) => {
  await page.goto("/policies/DEMO1");
  expect((await request.get("/policies")).status()).toBe(401);
  expect((await request.post("/api/action", { headers: { origin: "http://127.0.0.2:3310" }, data: { type: "stop" } })).status()).toBe(401);
  for (const path of ["/api/action", "/login", "/sources", "/history"]) expect((await request.get(`${PUBLIC}${path}`)).status(), path).toBe(404);
  expect((await request.post(`${PUBLIC}/api/action`, { data: {} })).status()).toBe(404);
});

test("로그인과 대시보드: 숫자가 DB와 같고 목록으로 이동한다 (키보드)", async () => {
  await page.goto("/");
  await page.getByLabel("비밀번호").fill(process.env.MYPOLY_ADMIN_E2E_PASSWORD!);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "대시보드" })).toBeVisible();
  const [{ total, held }] = await sql("select count(*)::int as total, count(*) filter (where publish_state = 'held')::int as held from mypoly.policies") as [{ total: number; held: number }];
  await expect(page.getByRole("link", { name: `전체 정책 ${total}` })).toBeVisible();
  await shot("01-dashboard");
  await axe("대시보드");
  const card = page.getByRole("link", { name: `공개 보류 ${held}` });
  for (let i = 0; i < 30 && !(await card.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(card).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText(`${held}건. 초안 상태와 공개 상태는`)).toBeVisible();
});

test("RAC-01 KI-61 관리자 쿠키는 공개 서비스의 어느 주소로도 전송되지 않는다", async () => {
  const viewer = await context.newPage();
  for (const url of [`${PUBLIC}/`, "http://127.0.0.1:3311/"]) {
    const request = viewer.waitForRequest(url);
    await viewer.goto(url);
    expect((await (await request).allHeaders()).cookie ?? "", url).not.toContain("mypoly_admin");
  }
  await viewer.close();
  const cookie = (await context.cookies()).find((c) => c.name === "mypoly_admin")!;
  // Domain이 없는 호스트 전용 쿠키다.
  expect(cookie).toMatchObject({ domain: "127.0.0.2", path: "/", httpOnly: true, secure: true, sameSite: "Strict" });
});

test("검색·거르기·쪽 이동", async () => {
  await page.goto("/policies");
  await expect(page.locator("tbody tr")).toHaveCount(20);
  await shot("02-list");
  await axe("목록");
  await page.getByRole("link", { name: "다음" }).click();
  await expect(page.getByText(/^2 \/ \d+쪽$/)).toBeVisible();
  await page.getByLabel("정책 이름").fill("면접 준비");
  await page.getByRole("button", { name: "찾기" }).click();
  await expect(page.getByRole("link", { name: TITLE })).toBeVisible();
  await page.getByLabel("게시 상태").selectOption("visible");
  await page.getByRole("button", { name: "찾기" }).click();
  // 게시 전 정책은 빠지고, 이름이 비슷한 공개 중 정책만 남는다.
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.getByRole("link", { name: TITLE })).toHaveCount(0);
  await page.getByLabel("게시 상태").selectOption("withdrawn");
  await page.getByRole("button", { name: "찾기" }).click();
  await expect(page.getByText("조건에 맞는 정책이 없어요")).toBeVisible();
});

test("상세: 원문과 구조화 결과를 비교하고, 초안을 만들어도 공개되지 않는다", async () => {
  await page.goto("/policies/DEMO1");
  await expect(page.getByRole("heading", { name: "정책 원문 (가상, 읽기 전용)" })).toBeVisible();
  await expect(page.locator("mark").first()).toContainText("만 19세 이상 34세 이하");
  await expect(page.getByText("원문 근거 없음")).toBeVisible();
  await ok("초안 만들기", "초안 만들기", "초안을 만들었어요");
  await expect(page.getByText("초안 버전 1", { exact: false }).first()).toBeVisible();
  expect(await publicTitle("DEMO1")).toBeNull();
  await shot("03-compare");
  await axe("비교");
});

test("조건 검수: 잘못된 값 거절, 근거 없는 L4 거절, 수정 후 승인", async () => {
  await page.goto("/policies/DEMO1/conditions/DEMO1-age");
  const edit = form("조건 수정");
  await expect(page.getByText("지금 값: 만 나이 19세 이상 34세 이하")).toBeVisible();
  await edit.getByLabel("최소 연령(만)").fill("40");
  await edit.getByLabel("최대 연령(만)").fill("20");
  await expect(edit.getByText("저장하지 않은 변경이 있어요")).toBeVisible();
  await edit.getByRole("button", { name: "초안에 수정 저장" }).click();
  await expect(edit.getByRole("alert")).toContainText("조건 값을 확인해 주세요");
  await expect(edit.getByLabel("최소 연령(만)")).toHaveValue("40");
  await edit.getByLabel("최소 연령(만)").fill("19");
  await edit.getByLabel("최대 연령(만)").fill("34");
  await edit.getByLabel("병역 등으로 늘 때의 최대 연령").fill("39");
  await expect(edit.getByText("만 나이 19세 이상 34세 이하 (사유에 따라 39세까지)")).toBeVisible();
  // 고급 편집은 같은 값의 JSON을 보여주고, 돌아와도 값이 그대로다.
  await edit.getByLabel("고급(JSON) 편집").check();
  await expect(edit.getByLabel("값 (고급: JSON)")).toHaveValue('{"min":19,"max":34,"basis":"full_age","extendedMax":39}');
  await edit.getByLabel("고급(JSON) 편집").uncheck();
  await expect(edit.getByLabel("병역 등으로 늘 때의 최대 연령")).toHaveValue("39");
  await ok("조건 수정", "초안에 수정 저장", "초안에 저장했어요");
  expect((await sql("select content -> 'conditions' -> 0 -> 'value' as v from mypoly.policy_drafts where policy_id = 'DEMO1' and state = 'draft'"))[0].v)
    .toEqual({ min: 19, max: 34, basis: "full_age", extendedMax: 39 });

  const review = form("검수 결과");
  await review.getByLabel("승인 (L4)").check();
  await review.getByRole("button", { name: "검수 결과 저장" }).click();
  await expect(review.getByRole("alert")).toContainText("대조했는지 확인");
  await review.getByLabel("원문과 조건의 값·뜻이 일치하는지").check();
  await ok("검수 결과", "검수 결과 저장", "검수 결과를 기록했어요", []);
  await expect(page.getByText("✓ L4")).toBeVisible();
  await shot("04-condition");
  await axe("조건 검수");

  await page.goto("/policies/DEMO1/conditions/DEMO1-job");
  await expect(page.getByText("원문 근거 없음")).toBeVisible();
  await form("검수 결과").getByLabel("승인 (L4)").check();
  await form("검수 결과").getByLabel("원문과 조건의 값·뜻이 일치하는지").check();
  await form("검수 결과").getByRole("button", { name: "검수 결과 저장" }).click();
  await expect(form("검수 결과").getByRole("alert")).toContainText("승인할 수 없어요");
  await form("검수 결과").getByLabel("추가 확인 필요").check();
  await form("검수 결과").getByLabel("사유").fill("[가상] 구직 활동 기준이 원문에 없음");
  await ok("검수 결과", "검수 결과 저장", "검수 결과를 기록했어요");
});

test("RT-07 두 창에서 저장하면 나중 것은 충돌로 거절하고 다시 불러오게 한다", async () => {
  await page.goto("/policies/DEMO1");
  const other = await context.newPage();
  await other.goto("/policies/DEMO1");
  await form("기본 정보 수정", other).getByLabel("요약").fill("[가상] 다른 창의 수정");
  await form("기본 정보 수정", other).getByRole("button", { name: "초안에 저장" }).click();
  await expect(other.locator("#flash")).toContainText("초안에 저장했어요");
  await other.close();
  const mine = form("기본 정보 수정");
  await mine.getByLabel("요약").fill("[가상] 내 수정");
  await mine.getByRole("button", { name: "초안에 저장" }).click();
  await expect(mine.getByRole("alert")).toContainText("다른 변경이 먼저 저장됐어요");
  await expect(mine.getByLabel("요약")).toHaveValue("[가상] 내 수정");
  await shot("09-conflict");
  await mine.getByRole("button", { name: "최신 내용 불러오기" }).click();
  await expect(form("기본 정보 수정").getByLabel("요약")).toHaveValue("[가상] 다른 창의 수정");
});

test("RT-04 RT-09 검수 전 게시 불가 → 전체 검수 완료(미공개) → 게시 승인 → 공개 반영", async () => {
  await page.goto("/policies/DEMO1");
  await expect(form("게시 승인").getByRole("button", { name: "게시 승인" })).toBeDisabled();
  await ok("검수 요청", "검수 요청", "검수를 요청했어요");
  const draft = (await sql("select id::int, draft_version as v from mypoly.policy_drafts where policy_id = 'DEMO1' and state = 'submitted'"))[0] as { id: number; v: number };
  const [{ revision }] = await sql("select revision::int from mypoly.policy_revisions where policy_id = 'DEMO1'") as [{ revision: number }];
  // 화면의 버튼이 아니라 요청을 직접 보내도 검수 전에는 게시할 수 없다.
  expect(await apiStatus({ type: "approve", draftId: draft.id, version: draft.v, revision, confirm: true })).toBe(422);
  expect(await apiStatus({ type: "approve", draftId: draft.id, version: draft.v, revision, confirm: true }, "forged")).toBe(403);
  const complete = form("전체 검수 완료");
  await expect(complete.getByLabel("모든 조건이 L4")).toBeDisabled();
  await complete.getByRole("button", { name: "전체 검수 완료" }).click();
  await expect(page.getByText("게시 승인은 따로 해야 해요")).toHaveCount(0);
  await checkAll();
  await complete.getByRole("button", { name: "전체 검수 완료" }).click();
  await expect(page.getByText("게시 승인은 따로 해야 해요")).toBeVisible();
  expect(await publicTitle("DEMO1")).toBeNull();
  await expect(page.getByRole("heading", { name: /공개본과 초안의 차이/ })).toBeVisible();
  await shot("05-diff-and-approval");
  await axe("게시 승인 전");
  const approve = form("게시 승인");
  await approve.getByLabel("위 내용을 사용자에게 공개").check();
  await approve.getByRole("button", { name: "게시 승인" }).click();
  await expect(page.getByRole("button", { name: "초안 만들기" })).toBeVisible();
  expect(await publicTitle("DEMO1")).toBe(TITLE);
  await shot("06-published");
});

test("RT-12 수정 중에는 기존 공개본이 보이고, 보류·중단은 바로 반영된다", async () => {
  await ok("초안 만들기", "초안 만들기", "초안을 만들었어요");
  await form("기본 정보 수정").getByLabel("정책명").fill("[가상] 고친 제목");
  await ok("기본 정보 수정", "초안에 저장", "초안에 저장했어요");
  expect(await publicTitle("DEMO1")).toBe(TITLE);
  await ok("공개 보류", "공개 보류", "공개를 보류했어요", ["지금 사용자 화면에서 내려요"]);
  expect(await publicTitle("DEMO1")).toBeNull();
  await expect(page.getByText("낡은 초안")).toBeVisible();
  await form("공개 중단").getByLabel("중단 사유").fill("[가상] 지원 금액 오류");
  await form("공개 중단").getByLabel("잘못된 정보나 권한 문제로").check();
  await form("공개 중단").getByRole("button", { name: "공개 중단" }).click();
  await expect(page.getByText("✕ 공개 중단", { exact: true })).toBeVisible();
  expect((await sql("select publish_state as s from mypoly.policies where id = 'DEMO1'"))[0].s).toBe("withdrawn");
});

test("변경 이력과 출처 권한", async () => {
  await page.goto("/policies/DEMO1/history");
  for (const event of ["초안 생성", "초안 수정", "조건 승인", "조건 추가 확인 필요", "검수 요청", "전체 검수 완료", "게시 승인", "공개본 게시", "공개 보류", "공개 중단"]) {
    await expect(page.getByRole("cell", { name: event, exact: true }).first(), event).toBeVisible();
  }
  await expect(page.getByText("[가상] 지원 금액 오류", { exact: false })).toBeVisible();
  await shot("07-history");
  await axe("이력");
  await page.goto("/sources");
  await expect(page.getByRole("heading", { name: "출처 이용 권한 현황" })).toBeVisible();
  await expect(page.getByRole("button")).toHaveCount(0);
  await shot("08-sources");
  await axe("출처 권한");
});

test("RT-05 게시 권한이 없는 출처는 게시 승인을 할 수 없다", async () => {
  await page.goto("/policies/DEMO2");
  await form("초안 만들기").getByRole("button").click();
  await form("검수 요청").getByRole("button").click();
  await checkAll();
  await form("전체 검수 완료").getByRole("button").click();
  await expect(page.getByText("게시 승인은 따로 해야 해요")).toBeVisible();
  await sql("update mypoly.source_permissions set status = 'forbidden' where source_id = 'MOCK-A' and permission = 'publish'");
  try {
    await page.reload();
    await expect(page.getByText("게시할 수 없는 출처")).toBeVisible();
    await expect(form("게시 승인").getByRole("button", { name: "게시 승인" })).toBeDisabled();
  } finally {
    await sql("update mypoly.source_permissions set status = 'allowed' where source_id = 'MOCK-A' and permission = 'publish'");
  }
});

test("RAC-13 조건 구조와 근거 편집은 초안에만 반영되고, 승인은 다시 받아야 한다", async () => {
  const publicBefore = await sql("select node_id, parent_node_id, value from mypoly.policy_conditions where policy_id = 'M02' order by node_id");
  await page.goto("/policies/M02");
  await ok("초안 만들기", "초안 만들기", "초안을 만들었어요");
  await expect(page.getByText(/검수 진행률 \d+\/\d+/)).toBeVisible();
  const leaves = async () => (await sql("select c ->> 'node_id' as id, c ->> 'parent_node_id' as parent, c ->> 'node_type' as type, c ->> 'kind' as kind from mypoly.policy_drafts d, jsonb_array_elements(d.content -> 'conditions') c where d.policy_id = 'M02' and d.state = 'draft' order by 1")) as { id: string; parent: string | null; type: string; kind: string }[];
  const [first, second] = (await leaves()).filter((c) => c.type === "condition" && c.parent === null && c.id.startsWith("r"));
  const open = async (id: string) => page.getByText(new RegExp(`(조건|묶음) ${id.replace(".", "\\.")} 구조 바꾸기`)).click();
  await open(first!.id);
  await page.getByRole("form", { name: new RegExp(`조건 ${first!.id} 묶기`) }).getByRole("button").click();
  await expect(page.locator("#flash")).toContainText("새 묶음을 만들었어요");
  const group = (await leaves()).find((c) => c.type === "any_of")!;
  await open(second!.id);
  const move = page.getByRole("form", { name: new RegExp(`조건 ${second!.id} 옮기기`) });
  await move.getByLabel("옮길 곳").selectOption(group.id);
  await move.getByRole("button").click();
  await expect(page.locator("#flash")).toContainText("옮겼어요");
  expect((await leaves()).find((c) => c.id === second!.id)!.parent).toBe(group.id);
  await expect(page.getByRole("heading", { name: /하나 이상 충족 \(OR\)/ })).toBeVisible();
  await shot("12-structure");
  await axe("구조 편집");

  // 근거 추가: 원문에 없는 문장은 바로 표시한다.
  await page.goto(`/policies/M02/conditions/${encodeURIComponent((await sql(`select condition_id as c from mypoly.policy_conditions where policy_id = 'M02' and node_id = '${first!.id}'`))[0].c as string)}`);
  const edit = form("조건 수정");
  await edit.getByRole("button", { name: "근거 추가" }).click();
  await edit.getByLabel("근거 2의 원문 항목").fill("지원 대상");
  await edit.getByLabel("근거 2의 문장").fill("원문에 없는 문장");
  await expect(edit.getByText("✕ 원문에 없음")).toBeVisible();
  await ok("조건 수정", "초안에 수정 저장", "초안에 저장했어요");
  await form("검수 결과").getByLabel("승인 (L4)").check();
  await form("검수 결과").getByLabel("원문과 조건의 값·뜻이 일치하는지").check();
  await form("검수 결과").getByRole("button", { name: "검수 결과 저장" }).click();
  await expect(form("검수 결과").getByRole("alert")).toContainText("원문 항목에 그대로 있지 않아");
  await form("조건 수정").getByRole("button", { name: "근거 2 삭제" }).click();
  await ok("조건 수정", "초안에 수정 저장", "초안에 저장했어요");
  await shot("14-condition-form");

  // 삭제는 확인해야 하고, 공개본은 그대로다.
  await page.goto("/policies/M02");
  await open(second!.id);
  const remove = page.getByRole("form", { name: new RegExp(`조건 ${second!.id} 삭제`) });
  await remove.getByRole("checkbox").check();
  await remove.getByRole("button", { name: "삭제" }).click();
  await expect(page.locator("#flash")).toContainText("초안에서 삭제했어요");
  await expect(page.getByText(/삭제 1/)).toBeVisible();
  expect(await sql("select node_id, parent_node_id, value from mypoly.policy_conditions where policy_id = 'M02' order by node_id")).toEqual(publicBefore);
});

test("RT-06 원문이 바뀌면 낡은 초안은 게시할 수 없고, 공개 정책은 보류하고 재검수를 요구한다", async () => {
  // DEMO2의 초안은 검수 완료 상태다.
  const draft = (await sql("select id::int, draft_version as v from mypoly.policy_drafts where policy_id = 'DEMO2' and state = 'reviewed'"))[0] as { id: number; v: number };
  await sql("update mypoly.policy_source_records set raw = jsonb_set(raw, '{지원 대상}', '\"[가상] 만 19세 이상 29세 이하\"'), content_hash = 'changed-e2e' where policy_id = 'DEMO2'");
  await page.goto("/policies/DEMO2");
  await expect(page.getByText("✕ 원문이 바뀌었어요")).toBeVisible();
  await expect(page.getByText("✕ 원문에 없음").first()).toBeVisible();
  await expect(form("게시 승인").getByRole("button", { name: "게시 승인" })).toBeDisabled();
  const [{ revision }] = await sql("select revision::int from mypoly.policy_revisions where policy_id = 'DEMO2'") as [{ revision: number }];
  expect(await apiStatus({ type: "approve", draftId: draft.id, version: draft.v, revision, confirm: true })).toBe(409);
  expect(await publicTitle("DEMO2")).toBeNull();
  await shot("13-source-change");

  // 이미 공개된 정책: 근거가 사라지면 사용자 화면에서 내려간다.
  const published = (await sql("select p.id from mypoly.published_policies p join mypoly.condition_evidence e on e.policy_id = p.id join mypoly.policy_source_records r on r.policy_id = p.id where p.id <> 'M02' order by p.id limit 1"))[0].id as string;
  expect(await publicTitle(published)).not.toBeNull();
  await sql(`update mypoly.policy_source_records set raw = jsonb_build_object('안내', '[가상] 내용이 모두 바뀜'), content_hash = 'changed-e2e' where policy_id = '${published}'`);
  expect(await publicTitle(published)).toBeNull();
  await page.goto(`/policies/${published}`);
  await expect(page.getByText("! 재검수 필요")).toBeVisible();
  await expect(page.getByText("안전을 위해 공개를 보류했어요")).toBeVisible();
});

test("SAC-11 가상 원문 → Mock 구조화 → 검수 → 게시 → 사용자 화면", async () => {
  execFileSync("node", ["scripts/structuring/run.ts", "data/mock/documents/sample.json"], { env: process.env, stdio: "pipe" });
  const id = (await sql("select id from mypoly.policies where external_id = 'DOC-ANYANG-001'"))[0].id as string;
  expect(await publicTitle(id)).toBeNull();
  await page.goto(`/policies/${id}`);
  await expect(page.getByRole("heading", { name: "자동 구조화 결과" })).toBeVisible();
  await expect(page.getByText("AI 모델의 결과가 아니에요")).toBeVisible();
  await expect(page.getByText(/누락 위험 \d+건/)).toBeVisible();
  await expect(page.getByText("✓ L4")).toHaveCount(0);
  await expect(form("게시 승인").getByRole("button", { name: "게시 승인" })).toBeDisabled();
  await shot("15-structuring");
  await axe("구조화 결과");
  await checkAll();
  await form("전체 검수 완료").getByRole("button").click();
  await expect(page.getByText("게시 승인은 따로 해야 해요")).toBeVisible();
  expect(await publicTitle(id)).toBeNull();
  await form("게시 승인").getByRole("checkbox").check();
  await form("게시 승인").getByRole("button", { name: "게시 승인" }).click();
  await expect(page.getByRole("button", { name: "초안 만들기" })).toBeVisible();
  expect(await publicTitle(id)).toBe("[가상] 안양 청년 취업 준비 지원");
});

test("좁은 화면에서도 가로로 넘치지 않는다", async () => {
  await page.setViewportSize({ width: 390, height: 800 });
  for (const path of ["/", "/policies", "/policies/DEMO2", "/policies/DEMO2/conditions/DEMO2-age", "/policies/DEMO1/history", "/sources", "/history"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(0);
  }
  await page.goto("/policies/DEMO2");
  await shot("10-narrow-compare");
  await page.setViewportSize({ width: 1280, height: 800 });
});

test("RT-01 세션이 끝난 뒤의 저장은 거절하고 입력을 남긴다", async () => {
  await page.goto("/policies/DEMO2");
  const edit = form("기본 정보 수정");
  await edit.getByLabel("요약").fill("[가상] 만료 뒤 저장 시도");
  await context.clearCookies();
  await edit.getByRole("button", { name: "초안에 저장" }).click();
  await expect(edit.getByRole("alert")).toContainText("로그인이 만료됐어요");
  await expect(edit.getByLabel("요약")).toHaveValue("[가상] 만료 뒤 저장 시도");
  expect((await sql("select count(*)::int as n from mypoly.policy_drafts where content::text like '%만료 뒤 저장 시도%'"))[0].n).toBe(0);
});

test("DB가 멈추면 저장하지 않고 오류를 알리며, 다른 데이터로 대신하지 않는다", async () => {
  await edit();
  async function edit() {
    // 새로 로그인한다. 저장하지 않은 입력 경고는 이 이동에서 받아들인다.
    page.once("dialog", (d) => void d.accept());
    await page.goto("/login");
    await page.getByLabel("비밀번호").fill(process.env.MYPOLY_ADMIN_E2E_PASSWORD!);
    await page.getByRole("button", { name: "로그인" }).click();
    await expect(page.getByRole("heading", { name: "대시보드" })).toBeVisible();
    await page.goto("/policies/DEMO2");
  }
  await form("기본 정보 수정").getByLabel("요약").fill("[가상] DB 중단 중 저장");
  const seen = errors.length;
  execFileSync("docker", ["stop", CONTAINER]);
  await form("기본 정보 수정").getByRole("button", { name: "초안에 저장" }).click();
  await expect(form("기본 정보 수정").getByRole("alert")).toContainText("DB 연결을 확인해 주세요", { timeout: 30_000 });
  page.once("dialog", (d) => void d.accept());
  await page.goto("/policies");
  await expect(page.getByRole("heading", { name: "정보를 불러오지 못했어요" })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("body")).not.toContainText(/postgres|5432[0-9]|mypoly_review_app|면접 준비/);
  await shot("11-db-error");
  execFileSync("docker", ["start", CONTAINER]);
  await expect.poll(() => sql("select 1").then(() => true, () => false), { timeout: 60_000 }).toBe(true);
  await page.goto("/policies");
  await expect(page.locator("tbody tr")).toHaveCount(20, { timeout: 30_000 });
  // 중단 중에 일부러 만든 서버 렌더 오류(React #441)만 뺀다.
  errors.push(...errors.splice(seen).filter((e) => !e.includes("error #441")));
});

test("로그아웃하면 다시 들어갈 수 없다", async () => {
  await page.getByRole("link", { name: "로그아웃" }).click();
  await page.getByRole("button", { name: "로그아웃" }).click();
  await expect(page.getByLabel("비밀번호")).toBeVisible();
  await page.goto("/");
  expect(new URL(page.url()).pathname).toBe("/login");
  expect(errors).toEqual([]);
});
