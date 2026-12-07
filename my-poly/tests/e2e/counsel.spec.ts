// AI 상담 흐름 (가상 분석). 네트워크를 감시해 무엇이 언제 나가는지 확인한다.
import type { Page, Request } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

const PHONE = ["010", "9876", "5432"].join("-");
const STORY = "안양 사는 27살 취업 준비생이에요. 월세가 부담돼요.";

/** 서술 일부를 담은 요청을 모은다. */
function watch(page: Page, needle = "취업 준비") {
  const requests: Request[] = [];
  page.on("request", (r) => {
    if (decodeURIComponent(r.url()).includes(needle) || (r.postData() ?? "").includes(needle)) requests.push(r);
  });
  return requests;
}
const write = async (page: Page, text: string) => {
  await page.goto("/counsel");
  await page.getByLabel("내 상황").fill(text);
  await page.getByRole("button", { name: "AI 분석 요청" }).click();
};
const consent = (page: Page) => page.getByRole("dialog", { name: "분석하기 전에 확인해 주세요" });
/** 동의 → 보낼 내용 확인 → 전송 */
const approve = async (page: Page) => {
  await consent(page).getByRole("button", { name: "동의하고 내용 확인하기" }).click();
  await page.getByRole("button", { name: "이대로 보내기" }).click();
};
const agree = async (page: Page) => {
  await approve(page);
  await expect(page.getByRole("heading", { name: "이렇게 이해했어요" })).toBeVisible();
};

test("AT-26 AC-10-1 AC-10-3 AC-10-4 UC-03-2 메인에서 시작해도 동의 전에는 아무것도 보내지 않는다", async ({ page }) => {
  const sent = watch(page);
  await page.goto("/");
  await page.getByLabel("내 상황").fill(STORY);
  await expect(page.getByText("회사나 학교 이름은 적지 않아도 돼요")).toBeVisible();
  await page.getByRole("button", { name: "상담 시작" }).click();
  await expect(consent(page)).toBeVisible();
  await expect(consent(page)).toContainText("지금은 외부 AI 회사로 보내지 않아요");
  await expect(consent(page).getByRole("checkbox")).toHaveCount(0);
  const [yes, no] = [await consent(page).getByRole("button", { name: "동의하고 내용 확인하기" }).boundingBox(), await consent(page).getByRole("button", { name: "동의 안 함" }).boundingBox()];
  expect([yes!.width, yes!.height]).toEqual([no!.width, no!.height]);
  expect(sent).toEqual([]);
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length + document.cookie.length)).toBe(0);
  expect(page.url()).toMatch(/\/counsel$/);
});

test("AT-22 AC-10-6 동의 거부: 호출 0, 글 유지, 빠른 찾기", async ({ page }) => {
  const sent = watch(page);
  await write(page, STORY);
  await consent(page).getByRole("button", { name: "동의 안 함" }).click();
  await expect(page.getByText("선택만으로도 추천받을 수 있어요")).toBeVisible();
  await expect(page.getByLabel("내 상황")).toHaveValue(STORY);
  expect(sent).toEqual([]);
  await page.getByRole("link", { name: "빠른 정책 찾기로 계속하기" }).click();
  await expect(page.getByRole("heading", { name: "나이와 사는 곳을 알려 주세요" })).toBeVisible();
});

test("AT-11 AT-18 AC-10-7 AC-15-3 식별 정보는 가리고 민감 문장은 빼고 보낸다", async ({ page }) => {
  await write(page, `취업 준비 중이에요. 연락처는 ${PHONE}이에요. 기초수급자예요.`);
  const request = page.waitForRequest("**/api/counsel/analyze");
  await agree(page);
  const body = (await request).postData()!;
  expect(body).not.toContain(PHONE);
  expect(body).not.toContain("수급");
  expect(body).toContain("[전화번호]");
  await expect(page.getByTestId("minimized")).toContainText("전화번호");
  await expect(page.getByTestId("minimized")).toContainText("민감한 내용이 담긴 문장은 보내지 않았어요");
  await expect(page.locator("#content")).not.toContainText("수급");
});

test("AC-12-1 AC-12-2 AC-12-3 AC-12-5 AC-13-1 확인·수정한 값이 매칭에 쓰인다", async ({ page }) => {
  await write(page, STORY);
  await agree(page);
  await expect(page.getByRole("heading", { name: "알려 주신 것" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "이런 도움도 필요할 수 있어요 (AI 짐작)" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "아직 몰라요" })).toBeVisible();
  await expect(page.getByText("만 나이가 맞는지 확인해 주세요")).toBeVisible();
  await expect(page.getByText("실제 AI가 이해한 것이 아니에요")).toBeVisible();

  await page.getByRole("button", { name: "만 나이 맞아요" }).click();
  await page.getByRole("button", { name: "구직 중 삭제" }).click();
  await page.getByRole("button", { name: "거주 지역 수정" }).click();
  await page.getByLabel("거주 지역 시·군·구").selectOption({ label: "군포시" });

  const request = page.waitForRequest("**/api/match");
  await page.getByRole("button", { name: "이대로 추천 받기" }).click();
  const profile = (await request).postDataJSON().profile;
  const answered = (value: unknown) => ({ status: "confirmed", origin: "answer", value });
  expect(profile.age).toEqual(answered(27));
  expect(profile.residenceRegion).toEqual(answered("GG-GUNPO"));
  expect(profile.employmentStatus).toEqual(answered("not_working"));
  expect(profile.jobSeeking).toBeUndefined();
  expect(profile.inferredNeeds).toEqual(["jobs", "housing"].filter((c) => !profile.interests.includes(c)));

  await expect(page.getByRole("heading", { level: 1 })).toContainText("도움이 될 정책");
  await expect(page.getByTestId("summary")).toContainText("정책");
  await expect(page.getByText("정리한 내용 (규칙으로 작성)")).toBeVisible();
  await expect(page.getByRole("link", { name: "상황 확인" })).toHaveAttribute("href", "/counsel/review");
  const card = page.locator("#group-A article, #group-B article, #group-C article").first();
  await expect(card.getByTestId("reason")).not.toBeEmpty();
  await expect(card.getByTestId("conditions")).toContainText("확인된 조건");
});

test("AT-08 AC-08-6 AC-10-2 추가 질문을 건너뛰고, 확인한 값은 빠른 찾기에 남는다", async ({ page }) => {
  await write(page, STORY);
  await agree(page);
  await page.getByRole("button", { name: "만 나이 맞아요" }).click();
  await page.getByRole("button", { name: "이대로 추천 받기" }).click();
  const asked = () => page.locator("[data-question]").evaluateAll((els) => els.map((el) => el.getAttribute("data-question")!));
  await expect(page.locator("[data-question]").first()).toBeVisible();
  const first = await asked();
  expect(first).not.toContain("age");
  await page.getByRole("button", { name: "건너뛰기" }).click();
  await expect(page.getByTestId("changed")).toBeVisible();
  for (const name of await asked()) expect(first).not.toContain(name);
  await page.getByRole("link", { name: "상황 확인" }).click();
  await page.getByRole("link", { name: "글 다시 쓰기" }).click();
  await page.getByRole("link", { name: "AI 없이 빠른 정책 찾기" }).click();
  await expect(page.getByLabel("만 나이 (필수)")).toHaveValue("27");
});

test("AC-12-4 서로 다른 말은 골라 달라고 묻고, 고르지 않아도 진행한다", async ({ page }) => {
  await write(page, "회사 다니고 있어요. 요즘 일은 안 하고 있고요.");
  await agree(page);
  await expect(page.getByRole("heading", { name: "어느 쪽이 맞나요?" })).toBeVisible();
  await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
  const request = page.waitForRequest("**/api/match");
  await page.getByRole("button", { name: "이대로 추천 받기" }).click();
  expect((await request).postDataJSON().profile.employmentStatus).toEqual({ status: "conflict" });
});

test("AE-06 아무것도 추출하지 못해도 직접 채울 수 있다", async ({ page }) => {
  await write(page, "그냥 뭐라도 도움받고 싶어요");
  await agree(page);
  await expect(page.getByText("글에서 정리할 내용을 찾지 못했어요")).toBeVisible();
  await expect(page.getByText("맞는 정책이 없다는 뜻이 아니에요")).toBeVisible();
  await page.getByRole("button", { name: "만 나이 입력" }).click();
  await page.getByLabel("만 나이", { exact: true }).fill("25");
  await page.getByRole("button", { name: "적용" }).click();
  await page.getByRole("button", { name: "이대로 추천 받기" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("도움이 될 정책");
});

test("AT-15 AC-14-1 AC-14-3 안전 우선: 안내가 먼저, AI 전송 없음, 정책 카드 없음", async ({ page }) => {
  const sent = watch(page, "죽고");
  await write(page, "다 끝내버리고 싶고 죽고 싶어요");
  const heading = page.getByRole("heading", { name: "먼저 도움받을 수 있는 곳이에요" });
  await expect(heading).toBeFocused();
  await expect(page.locator('#content a[href="tel:109"]')).toBeVisible();
  await expect(consent(page)).toBeHidden();
  await expect(page.locator("article")).toHaveCount(0);
  await expect(page.locator("#content").getByText("모두 알아채지는 못해요")).toBeVisible();
  await expect(page.locator("#content").getByText("전문가 검토 전")).toBeVisible();
  await page.getByRole("link", { name: "빠른 정책 찾기로 계속하기" }).click();
  expect(sent).toEqual([]);
});

test("폭력 신호에는 112와 1366을, 생계 위기에는 129를 안내한다", async ({ page }) => {
  await write(page, "같이 사는 사람에게 맞고 있어요");
  await expect(page.locator('#content a[href="tel:112"]')).toBeVisible();
  await expect(page.locator('#content a[href="tel:1366"]')).toBeVisible();
  await write(page, "오늘 밤 잘 곳이 없고 너무 우울해요");
  await expect(consent(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-help="livelihood"] a[href="tel:129"]')).toBeVisible();
  await expect(page.locator('[data-help="support"] a[href="tel:1577-0199"]')).toBeVisible();
});

test("맥락 확인: 답하기 전에는 보내지 않고, 답에 따라 갈린다", async ({ page }) => {
  const sent = watch(page, "사라지고");
  await write(page, "그냥 다 사라지고 싶어요. 취업이 안 돼요.");
  await expect(page.getByRole("heading", { name: "말씀을 조금 더 확인하고 싶어요" })).toBeVisible();
  await expect(consent(page)).toBeHidden();
  await expect(page.locator('#content a[href="tel:109"]')).toBeVisible();
  expect(sent).toEqual([]);
  await page.getByRole("button", { name: "네, 지금 위험해요" }).click();
  await expect(page.getByRole("heading", { name: "먼저 도움받을 수 있는 곳이에요" })).toBeVisible();
  expect(sent).toEqual([]);

  await write(page, "그냥 다 사라지고 싶어요. 취업이 안 돼요.");
  await page.getByRole("button", { name: "힘들지만 지금 위험하진 않아요" }).click();
  await expect(consent(page)).toBeVisible();
  const request = page.waitForRequest("**/api/counsel/analyze");
  await agree(page);
  expect((await request).postDataJSON().contextCleared).toBe(true);
});

test("AT-12 AE-04 AE-05 실패해도 글이 남고 다시 시도·빠른 찾기를 제공한다", async ({ page }) => {
  let mode: "down" | "invalid" | "network" | "ok" = "down";
  await page.route("**/api/counsel/analyze", (route) =>
    mode === "ok" ? route.continue()
    : mode === "network" ? route.abort()
    : route.fulfill({ status: 502, json: { error: { code: mode === "down" ? "AI_UNAVAILABLE" : "AI_INVALID_OUTPUT" } } }));
  await page.goto("/counsel");
  await page.getByLabel("내 상황").fill(STORY);
  const attempt = async (message: string) => {
    await page.getByRole("button", { name: "AI 분석 요청" }).click();
    await approve(page);
    await expect(page.getByText(message)).toBeVisible();
    await expect(page.getByLabel("내 상황")).toHaveValue(STORY);
    await expect(page.getByRole("link", { name: "빠른 정책 찾기로 계속하기" })).toBeVisible();
  };
  await attempt("지금은 상황 정리가 어려워요");
  mode = "invalid";
  await attempt("정리 결과를 확인할 수 없어 사용하지 않았어요");
  mode = "network";
  await attempt("인터넷 연결을 확인해 주세요");
});

test("UC-04-1 분석 중 취소할 수 있고, 20초를 넘으면 글을 둔 채 안내한다", async ({ page }) => {
  await page.clock.install();
  await page.route("**/api/counsel/analyze", () => new Promise(() => {}));
  await write(page, STORY);
  await approve(page);
  await expect(page.getByRole("heading", { name: "적어 주신 내용을 정리하고 있어요" })).toBeVisible();
  await page.getByRole("button", { name: "취소" }).click();
  await expect(page.getByLabel("내 상황")).toHaveValue(STORY);
  await page.getByRole("button", { name: "AI 분석 요청" }).click();
  await approve(page);
  await page.clock.fastForward(20_500);
  await expect(page.getByText("지금은 상황 정리가 어려워요")).toBeVisible();
  await expect(page.getByLabel("내 상황")).toHaveValue(STORY);
});

test("AE-01 AE-02 AE-09 빈 입력, 2,000자 초과, 새로고침", async ({ page }) => {
  await write(page, "   ");
  await expect(page.getByText("상황이나 고민을 한 줄이라도 적어 주세요")).toBeVisible();
  await write(page, "가".repeat(2001));
  await expect(page.getByText("글은 자르지 않았어요")).toBeVisible();
  await expect(page.getByLabel("내 상황")).toHaveValue("가".repeat(2001));
  await page.goto("/counsel/review");
  await expect(page.getByText("새로고침하면 사라져요")).toBeVisible();
});

test("AC-10-5 AT-16 빠른 찾기만 쓰면 분석 요청이 없다", async ({ page }) => {
  let calls = 0;
  page.on("request", (r) => r.url().includes("/api/counsel") && calls++);
  await page.goto("/find");
  await page.getByLabel("만 나이 (필수)").fill("25");
  await page.getByLabel("거주 (필수) 시·도").selectOption({ label: "경기도" });
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("radio", { name: "일하고 있지 않아요" }).check();
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("button", { name: "건너뛰기" }).click();
  await page.getByRole("button", { name: "추천 받기" }).click();
  await expect(page.locator("#group-A")).toBeVisible();
  expect(calls).toBe(0);
});

test("AT-20 AT-21 AT-25 질문은 3회까지, 분석은 8회까지이며 그 뒤에도 결과를 볼 수 있다", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/counsel/analyze", (route) => {
    calls++;
    return route.fulfill({ status: 502, json: { error: { code: "AI_UNAVAILABLE" } } });
  });
  await page.goto("/counsel");
  await page.getByLabel("내 상황").fill(STORY);
  for (let i = 0; i < 9; i++) {
    await page.getByRole("button", { name: "AI 분석 요청" }).click();
    await approve(page);
    await expect(page.getByRole("link", { name: "빠른 정책 찾기로 계속하기" })).toBeVisible();
  }
  await expect(page.getByText("분석할 수 있는 횟수를 다 썼어요")).toBeVisible();
  expect(calls).toBe(8);
});

test("AC-13-5 AT-21 첫 질문에서 '결과만 볼게요'를 누르면 지금 정보의 결과를 본다", async ({ page }) => {
  await write(page, STORY);
  await agree(page);
  await page.getByRole("button", { name: "이대로 추천 받기" }).click();
  await page.getByRole("button", { name: "결과만 볼게요" }).click();
  await expect(page.locator("[data-question]")).toHaveCount(0);
  await expect(page.locator("#group-B article").first()).toBeVisible();
});

test.describe("전송 직전 미리보기", () => {
  const box = (page: Page) => page.getByLabel("아래 글 그대로 보내요");
  const toPreview = async (page: Page, text: string) => {
    await write(page, text);
    await consent(page).getByRole("button", { name: "동의하고 내용 확인하기" }).click();
    await expect(page.getByRole("heading", { name: "보내기 전에 확인해 주세요" })).toBeFocused();
  };
  const bodies = (page: Page) => {
    const sent: string[] = [];
    page.on("request", (r) => r.url().includes("/api/counsel/analyze") && sent.push(r.postDataJSON().text));
    return sent;
  };

  test("보이는 글과 보내는 글이 같고, 확인하기 전에는 보내지 않는다", async ({ page }) => {
    const sent = bodies(page);
    await toPreview(page, `  취업 준비 중이에요. 번호는 ${PHONE}이에요. 우울증 치료 중이에요.  `);
    const shown = await box(page).inputValue();
    expect(shown).toBe("취업 준비 중이에요. 번호는 [전화번호]이에요.");
    await expect(page.getByText("모두 찾지는 못해요")).toBeVisible();
    expect(sent).toEqual([]);
    await page.getByRole("button", { name: "이대로 보내기" }).click();
    await expect(page.getByRole("heading", { name: "이렇게 이해했어요" })).toBeVisible();
    expect(sent).toEqual([shown]);
  });

  test("직접 고친 글이 그대로 나간다", async ({ page }) => {
    const sent = bodies(page);
    await toPreview(page, "가상회사에 다니고 있어요.");
    await box(page).fill("회사에 다니고 있어요.");
    await page.getByRole("button", { name: "이대로 보내기" }).click();
    await expect(page.getByRole("heading", { name: "이렇게 이해했어요" })).toBeVisible();
    expect(sent).toEqual(["회사에 다니고 있어요."]);
  });

  test("고치면서 넣은 식별·민감 정보는 다시 검사해 보여준 뒤에야 보낸다", async ({ page }) => {
    const sent = bodies(page);
    await toPreview(page, "취업 준비 중이에요.");
    await box(page).fill(`취업 준비 중이에요. 연락은 ${PHONE}. 기초수급자예요.`);
    await page.getByRole("button", { name: "이대로 보내기" }).click();
    await expect(page.getByText("검사에서 더 가리거나 뺀 내용이 있어요")).toBeVisible();
    await expect(box(page)).toHaveValue("취업 준비 중이에요. 연락은 [전화번호].");
    expect(sent).toEqual([]);
    await page.getByRole("button", { name: "이대로 보내기" }).click();
    await expect(page.getByRole("heading", { name: "이렇게 이해했어요" })).toBeVisible();
    expect(sent).toEqual(["취업 준비 중이에요. 연락은 [전화번호]."]);
  });

  test("고치면서 위험 신호가 생기면 보내지 않고 안전 안내", async ({ page }) => {
    const sent = bodies(page);
    await toPreview(page, "취업 준비 중이에요.");
    await box(page).fill("취업 준비 중인데 죽고 싶어요.");
    await page.getByRole("button", { name: "이대로 보내기" }).click();
    await expect(page.getByRole("heading", { name: "먼저 도움받을 수 있는 곳이에요" })).toBeVisible();
    expect(sent).toEqual([]);
  });

  test("고치면서 애매한 표현이 생기면 되묻고, 답한 뒤 같은 글로 돌아온다", async ({ page }) => {
    const sent = bodies(page);
    await toPreview(page, "취업 준비 중이에요.");
    await box(page).fill("취업이 안 돼서 다 사라지고 싶어요.");
    await page.getByRole("button", { name: "이대로 보내기" }).click();
    await expect(page.getByRole("heading", { name: "말씀을 조금 더 확인하고 싶어요" })).toBeVisible();
    expect(sent).toEqual([]);
    await page.getByRole("button", { name: "그런 뜻이 아니었어요" }).click();
    await expect(box(page)).toHaveValue("취업이 안 돼서 다 사라지고 싶어요.");
    expect(sent).toEqual([]);
  });

  test("취소하면 보내지 않고 원래 글이 남으며, 빠른 찾기로 갈 수 있다", async ({ page }) => {
    const sent = bodies(page);
    await toPreview(page, STORY);
    await box(page).fill("다른 내용");
    await page.getByRole("button", { name: "취소" }).click();
    await expect(page.getByLabel("내 상황")).toHaveValue(STORY);
    await page.getByRole("button", { name: "AI 분석 요청" }).click();
    await consent(page).getByRole("button", { name: "동의하고 내용 확인하기" }).click();
    await page.getByRole("link", { name: "빠른 정책 찾기로 계속하기" }).click();
    await expect(page.getByRole("heading", { name: "나이와 사는 곳을 알려 주세요" })).toBeVisible();
    expect(sent).toEqual([]);
  });
});

