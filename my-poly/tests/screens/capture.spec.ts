import type { Page } from "@playwright/test";
import { expandAll, expect, fillToReview, submitReview, test } from "../e2e/fixtures.ts";

test("핵심 화면 캡처", async ({ page }, info) => {
  const shot = async (page: Page, name: string, fullPage = true) => {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `screenshots/${info.project.name}/${name}.png`, fullPage, animations: "disabled" });
  };
  await page.goto("/");
  await shot(page, "1-main");
  await page.goto("/find");
  await shot(page, "2-find");
  await fillToReview(page);
  await shot(page, "3-review");
  await submitReview(page);
  await expect(page.locator("#group-A")).toBeVisible();
  await shot(page, "4-results");
  await shot(page, "4-results-top", false);
  await page.locator('[data-slot="questions"]').scrollIntoViewIfNeeded();
  await shot(page, "4-results-question", false);
  const box = page.locator('[data-question="enrollmentStatus"]');
  await box.getByRole("radio", { name: "다니지 않아요" }).check();
  await page.getByRole("button", { name: "답하고 다시 비교하기" }).click();
  await expect(page.getByTestId("changed")).toBeVisible();
  await shot(page, "4-results-changed", false);
  await expandAll(page);
  await page.locator('article[data-policy="M02"] h3 a').click();
  await expect(page.locator("[data-condition]").first()).toBeVisible();
  await shot(page, "5-detail");
});

// 관심 분야를 "주거"로 고르면 가상 데이터에서 A가 0건이 된다 (응답 조작 없음).
test("A가 없는 결과 캡처", async ({ page }, info) => {
  await fillToReview(page, { interests: ["주거"] });
  await submitReview(page);
  await expect(page.locator("#group-A")).toContainText("아직 조건을 모두 확인한 정책은 없어요");
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `screenshots/${info.project.name}/6-results-no-a.png`, fullPage: true, animations: "disabled" });
});
