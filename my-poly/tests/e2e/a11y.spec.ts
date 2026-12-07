// 접근성: axe 자동 검사, 키보드, 초점, 좁은 화면·확대. 자동 검사 통과가 접근성 준수를 뜻하지 않는다.
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expandAll, expect, fillToReview, submitReview, test } from "./fixtures.ts";

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

async function scan(page: Page, name: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect.soft(violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`), name).toEqual([]);
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const path of ["/", "/help", "/about", "/privacy", "/explore", "/policies/M32", "/results", "/counsel", "/counsel/review", "/없는-페이지"]) {
  test(`axe: ${path}`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await scan(page, path);
  });
}

test("axe: 도움 연락처 창", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "지금 도움이 필요해요" }).click();
  await scan(page, "도움 연락처 창");
});

test("axe: 빠른 찾기 단계·오류·확인·결과·상세", async ({ page }) => {
  test.setTimeout(90_000); // 한 흐름에서 화면 7개를 검사한다
  await page.goto("/find");
  await scan(page, "1단계");
  await page.getByRole("button", { name: "다음" }).click();
  await scan(page, "1단계 오류");
  await page.getByLabel("만 나이 (필수)").fill("25");
  await page.getByLabel("거주 (필수) 시·도").selectOption({ label: "경기도" });
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByText("더 알려 주기").click();
  await scan(page, "2단계");
  await page.getByRole("radio", { name: "일하고 있지 않아요" }).check();
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByText("소득 알려 주기").click();
  await scan(page, "3단계");
  await page.getByRole("button", { name: "다음" }).click();
  await scan(page, "확인");
  await submitReview(page);
  await expect(page.locator("#group-A")).toBeVisible();
  await scan(page, "결과 (접힌 상태)");
  await expandAll(page);
  for (const summary of await page.locator("details.fold > summary").all()) await summary.click();
  await scan(page, "결과 (모두 펼침)");
  await page.locator("article h3 a").first().click();
  await expect(page.locator("[data-condition]").first()).toBeVisible();
  await scan(page, "상세 (조건 비교)");
});

test("키보드만으로 빠른 찾기를 마치고 결과를 본다", async ({ page }) => {
  const tabTo = async (name: string | RegExp, role: "button" | "link" | "radio" | "checkbox" | "combobox" | "textbox") => {
    const target = page.getByRole(role, { name, exact: typeof name === "string" }).first();
    for (let i = 0; i < 60; i++) {
      if (await target.evaluate((el) => el === document.activeElement)) return target;
      await page.keyboard.press("Tab");
    }
    throw new Error(`키보드로 도달하지 못함: ${name}`);
  };
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "본문 바로가기" })).toBeFocused();
  await tabTo(/^(선택만으로 )?빠른 정책 찾기$/, "link");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "나이와 사는 곳을 알려 주세요" })).toBeVisible();
  await tabTo("만 나이 (필수)", "textbox");
  await page.keyboard.type("25");
  await tabTo("거주 (필수) 시·도", "combobox");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByLabel("거주 (필수) 시·도")).toHaveValue("GG");
  await tabTo("다음", "button");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "지금 어떤 상황이세요?" })).toBeFocused();
  await tabTo("일하고 있어요", "radio");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "일하고 있지 않아요" })).toBeChecked();
  await tabTo("다음", "button");
  await page.keyboard.press("Enter");
  await tabTo("일자리", "checkbox");
  await page.keyboard.press("Space");
  await tabTo("다음", "button");
  await page.keyboard.press("Enter");
  await tabTo("추천 받기", "button");
  await page.keyboard.press("Enter");
  await expect(page.locator("#group-A")).toBeVisible();
});

test("도움 연락처 창: Esc로 닫으면 초점이 돌아온다 (UC-08-1, 08-3)", async ({ page }) => {
  await page.goto("/privacy");
  const open = page.getByRole("link", { name: "지금 도움이 필요해요" });
  await open.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "지금 바로 도움받을 수 있는 곳" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('a[href^="tel:"]')).toHaveCount(6);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
});

test("초점 표시가 보인다", async ({ page }) => {
  await page.goto("/explore");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle);
  expect(outline).toBe("solid");
});

test("320px, 200% 확대(640×400), 글자 2배에서 가로 스크롤이 없다", async ({ page }) => {
  test.setTimeout(120_000); // 세 화면 조건에서 전 화면을 돈다
  const views = [
    { width: 320, height: 640, fontSize: "" },
    { width: 640, height: 400, fontSize: "" },
    { width: 1280, height: 800, fontSize: "200%" },
  ];
  for (const { width, height, fontSize } of views) {
    await page.setViewportSize({ width, height });
    const check = async (name: string) => {
      if (fontSize) await page.evaluate((s) => (document.documentElement.style.fontSize = s), fontSize);
      expect.soft(await overflow(page), `${name} ${width}px ${fontSize}`).toBeLessThanOrEqual(0);
    };
    for (const path of ["/", "/find", "/explore", "/policies/M08", "/about"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await check(path);
    }
    await fillToReview(page);
    await check("확인");
    await submitReview(page);
    await expect(page.locator("#group-A")).toBeVisible();
    await check("결과");
  }
});

test("axe: 상담 동의 창·맥락 확인·안전 안내·상황 확인·상담 결과", async ({ page }) => {
  test.setTimeout(90_000);
  const request = async (text: string) => {
    await page.goto("/counsel");
    await page.getByLabel("내 상황").fill(text);
    await page.getByRole("button", { name: "AI 분석 요청" }).click();
  };
  await request("다 사라지고 싶어요");
  await expect(page.getByRole("heading", { name: "말씀을 조금 더 확인하고 싶어요" })).toBeVisible();
  await scan(page, "맥락 확인");
  await request("죽고 싶어요");
  await expect(page.getByRole("heading", { name: "먼저 도움받을 수 있는 곳이에요" })).toBeVisible();
  await scan(page, "안전 안내");
  await request("안양 사는 27살이고 회사 다니는데 일은 안 해요. 월세가 부담돼요. 오늘 잘 곳이 없어요.");
  await expect(page.getByRole("dialog")).toBeVisible();
  await scan(page, "동의 창");
  await page.getByRole("button", { name: "동의하고 내용 확인하기" }).click();
  await scan(page, "보낼 내용 확인");
  await page.getByRole("button", { name: "이대로 보내기" }).click();
  await expect(page.getByRole("heading", { name: "이렇게 이해했어요" })).toBeVisible();
  await page.getByText("더 알려 주기").click();
  await page.getByRole("button", { name: "거주 지역 수정" }).click();
  await scan(page, "상황 확인");
  await page.getByRole("button", { name: "이대로 추천 받기" }).click();
  await expect(page.locator("#group-A")).toBeVisible();
  await scan(page, "상담 결과");
});

test("키보드만으로 상담을 마친다", async ({ page }) => {
  await page.goto("/counsel");
  await page.getByLabel("내 상황").focus();
  await page.keyboard.type("안양 사는 취업 준비생이에요.");
  await page.getByRole("button", { name: "AI 분석 요청" }).focus();
  await page.keyboard.press("Enter");
  const agree = page.getByRole("button", { name: "동의하고 내용 확인하기" });
  for (let i = 0; i < 10 && !(await agree.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(agree).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "보내기 전에 확인해 주세요" })).toBeFocused();
  const confirm = page.getByRole("button", { name: "이대로 보내기" });
  for (let i = 0; i < 10 && !(await confirm.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(confirm).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "이렇게 이해했어요" })).toBeVisible();
  await page.getByRole("button", { name: "이대로 추천 받기" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#group-A")).toBeVisible();
});

test("320px에서 상담 화면에 가로 스크롤이 없다", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/counsel");
  await page.getByLabel("내 상황").fill("안양 사는 27살 취업 준비생이에요. 월세가 부담돼요. 회사 다니는데 일은 안 해요.");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "AI 분석 요청" }).click();
  await page.getByRole("button", { name: "동의하고 내용 확인하기" }).click();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "이대로 보내기" }).click();
  await expect(page.getByRole("heading", { name: "이렇게 이해했어요" })).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

