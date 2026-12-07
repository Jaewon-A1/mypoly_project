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

test("AI 상담 화면 캡처", async ({ page }, info) => {
  const shot = async (name: string, fullPage = true) => {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `screenshots/${info.project.name}/${name}.png`, fullPage, animations: "disabled" });
  };
  const request = async (text: string) => {
    await page.goto("/counsel");
    await page.getByLabel("내 상황").fill(text);
    await page.getByRole("button", { name: "AI 분석 요청" }).click();
  };
  await request("안양 사는 27살 취업 준비생이에요. 월세가 부담돼요.");
  await expect(page.getByRole("dialog")).toBeVisible();
  await shot("7-counsel-consent", false);
  await page.getByRole("button", { name: "동의하고 내용 확인하기" }).click();
  await shot("7-counsel-preview");
  await page.getByRole("button", { name: "이대로 보내기" }).click();
  await expect(page.getByRole("heading", { name: "이렇게 이해했어요" })).toBeVisible();
  await shot("8-counsel-review");
  await page.getByRole("button", { name: "만 나이 맞아요" }).click();
  await page.getByRole("button", { name: "이대로 추천 받기" }).click();
  await expect(page.locator("#group-A")).toBeVisible();
  await shot("9-counsel-results");
  await request("그냥 다 사라지고 싶어요");
  await expect(page.getByRole("heading", { name: "말씀을 조금 더 확인하고 싶어요" })).toBeVisible();
  await shot("10-counsel-context");
  await request("죽고 싶어요");
  await expect(page.getByRole("heading", { name: "먼저 도움받을 수 있는 곳이에요" })).toBeVisible();
  await shot("11-counsel-safety");
});

