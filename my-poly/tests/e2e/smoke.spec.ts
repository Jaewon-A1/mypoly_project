// 개발 환경 확인(TK-001). 화면 요구사항 검증이 아니다.
import { expect, test } from "@playwright/test";

test("자리 화면이 열리고 가로로 넘치지 않으며 보안 헤더가 있다", async ({ page }) => {
  const response = await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("몰라서 놓치는 정책이 없도록.");
  await expect(page.locator("html")).toHaveAttribute("lang", "ko");
  expect(response?.headers()["x-content-type-options"]).toBe("nosniff");
  expect(response?.headers()["x-powered-by"]).toBeUndefined();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
