// 모든 화면 테스트의 공통 감시: 브라우저 오류 0, 외부 주소 요청 0. (KI-22의 린트 공백 보완)
import { expect, type Page, test as base } from "@playwright/test";

export const test = base.extend<{ guard: void }>({
  guard: [
    async ({ page, baseURL }, use) => {
      const errors: string[] = [];
      const external: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => {
        // 일부러 만든 4xx·5xx 응답의 브라우저 기본 메시지는 제외한다.
        if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text());
      });
      page.on("request", (r) => {
        const url = r.url();
        if (!url.startsWith(baseURL!) && !url.startsWith("data:")) external.push(url);
      });
      await use();
      expect(errors, "브라우저 오류").toEqual([]);
      expect(external, "외부 요청").toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

export type Options = { age?: string; sido?: string; sigungu?: string; interests?: string[] };

/** 메인 → 4단계 입력 → 확인 화면까지 */
export async function fillToReview(page: Page, o: Options = {}) {
  await page.goto("/");
  await page.getByRole("link", { name: /^(선택만으로 )?빠른 정책 찾기$/ }).click();
  await page.getByLabel("만 나이 (필수)").fill(o.age ?? "25");
  await page.getByLabel("거주 (필수) 시·도").selectOption({ label: o.sido ?? "경기도" });
  if (o.sigungu !== "") await page.getByLabel("거주 (필수) 시·군·구").selectOption({ label: o.sigungu ?? "안양시" });
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("radio", { name: "일하고 있지 않아요" }).check();
  await page.getByRole("button", { name: "다음" }).click();
  for (const label of o.interests ?? ["일자리"]) await page.getByRole("checkbox", { name: label, exact: true }).check();
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByRole("heading", { name: "이대로 찾아볼까요?" })).toBeVisible();
}

export async function submitReview(page: Page) {
  const response = page.waitForResponse("**/api/match");
  await page.getByRole("button", { name: "추천 받기" }).click();
  const res = await response;
  // 로딩 화면의 제목과 구분해, 성공 응답이면 결과가 그려질 때까지 기다린다.
  const title = res.ok() ? /도움이 될 정책/ : "추천 결과";
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  return res;
}

/** 분류마다 접혀 있는 나머지 카드를 모두 펼친다. */
export async function expandAll(page: Page) {
  const more = page.getByRole("button", { name: /^더 보기/ });
  while (await more.count()) await more.first().click();
}
