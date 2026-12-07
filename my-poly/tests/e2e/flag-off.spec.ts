// 설정을 주지 않은 서버(공개 환경의 기본값): 상담은 닫히고 나머지는 동작한다.
import { expect, test } from "./fixtures.ts";

test("메인에 상담 입력이 없고 빠른 정책 찾기가 주 버튼이다", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByLabel("내 상황")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /상담 시작/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "빠른 정책 찾기", exact: true })).toBeVisible();
});

test("상담 화면 주소로 들어갈 수 없다", async ({ page }) => {
  for (const path of ["/counsel", "/counsel/review"]) {
    const response = await page.goto(path);
    expect(response!.status(), path).toBe(404);
    await expect(page.getByRole("heading", { name: "페이지를 찾을 수 없어요" })).toBeVisible();
  }
});

test("상담 API를 직접 불러도 막힌다", async ({ request }) => {
  const response = await request.post("/api/counsel/analyze?AI_COUNSELING_ENABLED=true", {
    headers: { "x-app-env": "internal" },
    data: { consent: true, noticeVersion: "mock-2026-12-07.1", text: "취업 준비 중이에요", enabled: true },
  });
  expect(response.status()).toBe(503);
  expect((await response.json()).error.code).toBe("UNAVAILABLE");
});

test("빠른 정책 찾기와 직접 도움 요청은 정상이다", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "빠른 정책 찾기", exact: true }).click();
  await page.getByLabel("만 나이 (필수)").fill("25");
  await page.getByLabel("거주 (필수) 시·도").selectOption({ label: "경기도" });
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("radio", { name: "일하고 있지 않아요" }).check();
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("button", { name: "건너뛰기" }).click();
  await page.getByRole("button", { name: "추천 받기" }).click();
  await expect(page.locator("#group-A")).toBeVisible();
  await page.getByRole("link", { name: "지금 도움이 필요해요" }).click();
  await expect(page.getByRole("dialog").locator('a[href="tel:119"]')).toBeVisible();
});
