// 직접 도움 요청: 탐지·AI·서버 호출·입력 없이, 모든 주요 화면에서 닿는다.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures.ts";

const PAGES = ["/", "/find", "/results", "/policies/M01", "/explore", "/about", "/privacy", "/없는-페이지"];
const open = (name: string) => ({ name, exact: true });

for (const path of PAGES) {
  test(`${path}: '지금 도움이 필요해요'로 서버 호출 없이 연락처를 연다`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    let calls = 0;
    page.on("request", (r) => r.url().includes("/api/") && calls++);
    await page.getByRole("link", open("지금 도움이 필요해요")).click();
    const dialog = page.getByRole("dialog", { name: "지금 바로 도움받을 수 있는 곳" });
    await expect(dialog).toBeVisible();
    for (const tel of ["119", "112", "109", "1577-0199", "1366", "129"]) await expect(dialog.locator(`a[href="tel:${tel}"]`)).toBeVisible();
    await expect(dialog.getByRole("textbox")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    expect(calls).toBe(0);
  });
}

test("확인되지 않은 번호는 확인된 정보처럼 보이지 않고, 1388은 없다", async ({ page }) => {
  await page.goto("/help");
  for (const tel of ["112", "119", "1577-0199"]) await expect(page.locator(`#content a[href="tel:${tel}"]`)).toContainText("안내 원문 확인 중");
  await expect(page.locator('#content a[href="tel:109"]')).toContainText("24시간");
  await expect(page.locator('a[href="tel:1388"]')).toHaveCount(0);
});

test("창을 닫으면 보던 흐름과 입력값이 그대로다", async ({ page }) => {
  await page.goto("/find");
  await page.getByLabel("만 나이 (필수)").fill("25");
  await page.getByRole("link", open("지금 도움이 필요해요")).click();
  await page.getByRole("button", { name: "닫고 계속 보기" }).click();
  await expect(page.getByLabel("만 나이 (필수)")).toHaveValue("25");
  await expect(page.getByRole("link", open("지금 도움이 필요해요"))).toBeFocused();
});

test("상담 화면에서는 '지금 위험해요'이며 동의 창 안에서도 열리고 글을 보내지 않는다", async ({ page }) => {
  let sent = 0;
  page.on("request", (r) => r.url().includes("/api/counsel") && sent++);
  await page.goto("/counsel");
  await page.getByLabel("내 상황").fill("취업 준비 중이에요");
  await page.getByRole("link", open("지금 위험해요")).click();
  await expect(page.getByRole("dialog", { name: "지금 바로 도움받을 수 있는 곳" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "AI 분석 요청" }).click();
  const consent = page.getByRole("dialog", { name: "분석하기 전에 확인해 주세요" });
  await consent.getByRole("link", { name: "지금 위험해요" }).click();
  const help = page.getByRole("dialog", { name: "지금 바로 도움받을 수 있는 곳" });
  await expect(help).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(consent).toBeVisible();
  expect(sent).toBe(0);
});

test("키보드와 320px에서도 쓸 수 있다", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");
  await page.getByRole("link", open("지금 도움이 필요해요")).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("자바스크립트가 없어도 도움 화면으로 이동한다", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL: baseURL! });
  const page = await context.newPage();
  await page.goto("/");
  await page.getByRole("link", open("지금 도움이 필요해요")).click();
  await expect(page).toHaveURL(/\/help$/);
  await expect(page.locator('#content a[href="tel:119"]')).toBeVisible();
  await context.close();
});
