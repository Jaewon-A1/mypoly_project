// 사용자 흐름. 화면 표시를 서버 매칭 응답과 대조한다.
import type { Page } from "@playwright/test";
import type { MatchResult } from "../../src/domain/match.ts";
import { expandAll, expect, fillToReview, submitReview, test } from "./fixtures.ts";

const GROUPS = ["A", "B", "C", "D"] as const;
const VERDICT = { eligible: "조건 충족", needs_check: "추가 확인 필요", ineligible: "조건 미충족" } as const;

test.describe("메인", () => {
  test("AC-01-1 AC-01-2 AC-01-3 AC-01-4 AC-01-5 AC-01-6 AC-01-7 슬로건, 두 방식, 분야, 고지", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("몰라서 놓치는 정책이 없도록.");
    await expect(page.getByLabel("내 상황 (미리 적어 보기)")).toBeVisible();
    await expect(page.getByRole("link", { name: "선택만으로 빠른 정책 찾기" })).toBeVisible();
    await expect(page.getByRole("region", { name: "분야별로 둘러보기" }).getByRole("link")).toHaveCount(8);
    await expect(page.getByText("정부·지자체의 공식 서비스는 아니에요")).toBeVisible();
    await expect(page.getByRole("link", { name: "개인정보 안내" })).toBeVisible();
    await expect(page.getByText("실제 신청 불가")).toBeVisible();
    await expect(page.locator("body")).not.toContainText("모든 정책");
    await page.getByRole("link", { name: "서비스 소개" }).click();
    await expect(page.getByText("정부·지자체의 공식 서비스가 아니며")).toBeVisible();
  });

  test("AI 상담은 준비 중이며 적은 글을 보내지 않는다. AC-10-8 2,000자", async ({ page }) => {
    await page.goto("/");
    const posts: string[] = [];
    page.on("request", (r) => r.method() !== "GET" && posts.push(r.url()));
    await page.getByRole("button", { name: "생활비가 부담돼요" }).click();
    await page.getByRole("button", { name: "독립하고 싶어요" }).click();
    const box = page.getByLabel("내 상황 (미리 적어 보기)");
    await expect(box).toHaveValue("생활비가 부담돼요 독립하고 싶어요");
    await box.fill("가".repeat(2003));
    await expect(page.getByText("3자 넘었어요")).toBeVisible();
    await expect(page.getByRole("button", { name: "AI 정책 상담 (준비 중)" })).toBeDisabled();
    expect(posts).toEqual([]);
  });

  test("UC-01-1 360×640에서 스크롤 없이 입력창이 보인다", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto("/");
    const box = await page.getByLabel("내 상황 (미리 적어 보기)").boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(640);
  });
});

test.describe("빠른 정책 찾기", () => {
  test("EX-02-1 EX-02-2 필수·형식 오류는 칸 아래에 표시하고 초점을 옮긴다", async ({ page }) => {
    await page.goto("/find");
    await page.getByRole("button", { name: "다음" }).click();
    await expect(page.getByText("만 나이: 값을 적어 주세요")).toBeVisible();
    await expect(page.getByText("거주 지역을 선택해 주세요")).toBeVisible();
    await expect(page.getByLabel("만 나이 (필수)")).toBeFocused();
    await page.getByLabel("만 나이 (필수)").fill("스물");
    await page.getByRole("button", { name: "다음" }).click();
    await expect(page.getByText("만 나이: 숫자만 적어 주세요")).toBeVisible();
    await expect(page.getByText("1/4단계")).toBeVisible();
  });

  test("AC-02-1 AC-02-3 AC-02-4 AC-02-5 UC-02-4 값 유지, 시·도 변경, 건너뜀, 수정 후 복귀", async ({ page }) => {
    await fillToReview(page);
    const row = (label: string) => page.locator("dl > div").filter({ has: page.getByText(label, { exact: true }) }).locator("dd strong");
    await expect(row("만 나이")).toHaveText("25세");
    await expect(row("거주 지역")).toHaveText("경기도 안양시");
    await expect(row("개인 월평균 소득(세전)")).toHaveText("건너뜀");

    await page.getByRole("button", { name: "만 나이 수정" }).click();
    await expect(page.getByLabel("만 나이 (필수)")).toHaveValue("25");
    await page.getByLabel("거주 (필수) 시·도").selectOption({ label: "서울특별시" });
    await expect(page.getByLabel("거주 (필수) 시·군·구")).toHaveValue("");
    await page.getByLabel("만 나이 (필수)").fill("31");
    await page.getByRole("button", { name: "확인으로 돌아가기" }).click();
    await expect(row("만 나이")).toHaveText("31세");
    await expect(row("거주 지역")).toHaveText("서울특별시");
    await expect(row("관심 분야")).toHaveText("일자리");
    await expect(page.locator("input[autocomplete='name'], input[type='tel'], input[type='email']")).toHaveCount(0);
  });

  test("AC-02-5 AC-10-5 화면에 입력한 값이 그대로 매칭 요청이 되고 저장·주소에 남지 않는다", async ({ page, context }) => {
    await fillToReview(page);
    const request = page.waitForRequest("**/api/match");
    await page.getByRole("button", { name: "추천 받기" }).click();
    const sent = (await request).postDataJSON();
    const form = (value: unknown) => ({ status: "confirmed", origin: "form", value });
    expect(sent.profile).toEqual({
      age: form(25), residenceRegion: form("GG-ANYANG"), employmentStatus: form("not_working"), interests: ["jobs"],
    });
    await expect(page).toHaveURL(/\/results$/);
    const stored = await page.evaluate(() => localStorage.length + sessionStorage.length + document.cookie.length);
    expect(stored).toBe(0);
    expect(await context.cookies()).toEqual([]);
  });

  test("AC-03-1 AC-03-2 8개 분야를 고르고 풀 수 있고, 고르지 않아도 전 분야를 비교한다", async ({ page }) => {
    await fillToReview(page, { interests: [] });
    await page.getByRole("button", { name: "관심 분야 수정" }).click();
    const boxes = page.getByRole("group", { name: "관심 분야 (선택, 여러 개)" }).getByRole("checkbox");
    await expect(boxes).toHaveCount(8);
    for (const box of await boxes.all()) await box.check();
    for (const box of await boxes.all()) await box.uncheck();
    await page.getByRole("button", { name: "확인으로 돌아가기" }).click();
    const data = (await (await submitReview(page)).json()) as MatchResult;
    const categories = new Set(Object.values(data.groups).flat().map((e) => e.categoryPrimary));
    expect(categories.size).toBeGreaterThan(3);
  });

  test("결과 주소로 바로 들어오면 다시 입력을 안내한다", async ({ page }) => {
    await page.goto("/results");
    await expect(page.getByText("정보를 다시 알려 주세요")).toBeVisible();
  });
});

test.describe("추천 결과", () => {
  test("AC-05-1 AC-05-3 AC-05-6 AC-05-7 AC-05-13 AC-05-14 AC-05-15 화면이 매칭 결과와 같다", async ({ page }) => {
    await fillToReview(page);
    const data = (await (await submitReview(page)).json()) as MatchResult;
    await expandAll(page);
    for (const g of GROUPS) {
      const cards = page.locator(`#group-${g} article`);
      await expect(cards).toHaveCount(data.groups[g].length);
      expect(await cards.evaluateAll((els) => els.map((el) => el.getAttribute("data-policy")))).toEqual(data.groups[g].map((e) => e.policyId));
      for (const e of data.groups[g]) {
        const card = page.locator(`#group-${g} article[data-policy="${e.policyId}"]`);
        await expect(card.locator(".badge").first()).toHaveText(VERDICT[e.verdict]);
        await expect(card.locator(".badge")).toHaveCount(2);
        // 조건이 아직 맞지 않는 D는 관련성이 아니라 맞춰야 할 조건을 보여준다.
        const reason = e.verdict === "ineligible" ? e.reasons.notMet.join(" · ") : e.reasons.connection[0];
        if (reason) await expect(card.getByTestId("reason")).toHaveText(reason);
        const pending = e.verdict === "needs_check" ? e.conditions.filter((c) => c.state === "needs_check").length : 0;
        if (e.verdict === "ineligible") await expect(card.getByTestId("conditions")).toHaveCount(0);
        else await expect(card.getByTestId("conditions")).toContainText(`확인할 조건 ${pending}`);
      }
    }
    await expect(page.locator("#content")).not.toContainText(/확률|맞춤도|\d+점|\d+% 일치/);
    await expect(page.getByText("최종 신청 자격은 해당 정책의 공식 운영기관에서 판단해요.")).toBeVisible();
    // AC-05-13: 상황 요약, 추천 수, 수정
    const count = GROUPS.reduce((n, g) => n + data.groups[g].length, 0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`도움이 될 정책 ${count}개를 찾았어요`);
    await expect(page.getByText("경기도 안양시 · 25세 · 일하고 있지 않아요")).toBeVisible();
    await expect(page.getByRole("link", { name: "수정" })).toHaveAttribute("href", "/find?step=4");
    for (const title of await page.locator("article h3").allTextContents()) expect(title).toContain("[가상]");
  });

  test("AC-05-12 필터는 개수만 바꾸고, 0건이면 지우기를 안내한다", async ({ page }) => {
    await fillToReview(page);
    const data = (await (await submitReview(page)).json()) as MatchResult;
    const total = GROUPS.reduce((n, g) => n + data.groups[g].length, 0);
    let calls = 0;
    page.on("request", (r) => r.url().includes("/api/match") && calls++);
    await page.getByText("필터", { exact: true }).click();
    await page.getByLabel("분야").selectOption("housing");
    await expect(page.getByRole("button", { name: /필터 지우기/ }).first()).toBeVisible();
    for (const card of await page.locator("#group-B article").all()) {
      const id = await card.getAttribute("data-policy");
      const original = data.groups.B.find((e) => e.policyId === id)!;
      expect(original.categoryPrimary).toBe("housing");
      await expect(card.locator(".badge").first()).toHaveText(VERDICT[original.verdict]);
    }
    await page.getByLabel("분야").selectOption("startup");
    await page.getByLabel("모집 상태").selectOption("upcoming");
    await expect(page.getByText(`필터를 지우면 ${total}건을 볼 수 있어요.`)).toBeVisible();
    expect(calls).toBe(0);
  });

  test("AC-08-2 AC-08-4 AC-08-5 AC-13-4 추가 질문에 답하면 다시 비교하고 알린다", async ({ page }) => {
    await fillToReview(page);
    await submitReview(page);
    const asked = () => page.locator("[data-question]").evaluateAll((els) => els.map((el) => el.getAttribute("data-question")!));
    const first = await asked();
    expect(first.length).toBeGreaterThanOrEqual(1);
    expect(first.length).toBeLessThanOrEqual(2);
    expect(first).toContain("enrollmentStatus");

    await page.locator('[data-question="enrollmentStatus"]').getByRole("radio", { name: "다니지 않아요" }).check();
    const request = page.waitForRequest("**/api/match");
    await page.getByRole("button", { name: "답하고 다시 비교하기" }).click();
    const profile = (await request).postDataJSON().profile;
    expect(profile.enrollmentStatus).toEqual({ status: "confirmed", origin: "answer", value: "not_enrolled" });
    for (const name of first.filter((n) => n !== "enrollmentStatus")) expect(profile[name]).toEqual({ status: "skipped" });
    await expect(page.getByTestId("changed")).toContainText("다시 비교했어요");

    const second = await asked();
    for (const name of second) expect(first).not.toContain(name);
  });

  test("AC-08-1 AC-08-6 건너뛰기는 3회 안에 끝나고, '결과만 볼게요'로 닫는다", async ({ page }) => {
    await fillToReview(page);
    await submitReview(page);
    await expect(page.locator("#group-B article").first()).toBeVisible();
    const seen: string[] = [];
    for (let round = 1; round <= 3; round++) {
      await expect(page.getByText(`(${round}/3)`)).toBeVisible();
      const now = await page.locator("[data-question]").evaluateAll((els) => els.map((el) => el.getAttribute("data-question")!));
      for (const n of now) expect(seen).not.toContain(n);
      seen.push(...now);
      await page.getByRole("button", { name: "건너뛰기" }).click();
    }
    await expect(page.locator("[data-question]")).toHaveCount(0);

    await fillToReview(page);
    await submitReview(page);
    await page.getByRole("button", { name: "결과만 볼게요" }).click();
    await expect(page.locator("[data-question]")).toHaveCount(0);
  });

  test("다른 지역 신호가 있는 정책은 접힌 목록에 분리한다", async ({ page }) => {
    await fillToReview(page);
    const data = (await (await submitReview(page)).json()) as MatchResult;
    expect(data.otherRegion.map((e) => e.policyId)).toContain("M38");
    await expect(page.locator('#group-B article[data-policy="M38"], #group-C article[data-policy="M38"]')).toHaveCount(0);
    const card = page.locator('article[data-policy="M38"]');
    await expect(card).toBeHidden();
    await page.getByText(/다른 지역의 지원 기회도 살펴보세요/).click();
    await expect(card).toBeVisible();
    await expect(card).toContainText("거주 요건을 공식 공고에서 확인해 주세요");
  });

  // 확장이 일어나는 상황을 응답으로 만들어 화면 표시만 확인한다 (규칙은 T-21·22).
  test("AC-09-1 AC-09-4 넓혀 본 방식과 정책이 적다는 사실·기준일을 표시한다", async ({ page }) => {
    await page.route("**/api/match", async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as MatchResult;
      const wide = body.groups.C[0]!;
      body.groups = { A: [], B: [], C: [], D: [] };
      body.excluded.lowRelevance = [{ ...wide, group: "excluded", excludedReason: "low_relevance" }];
      body.expansion = {
        applied: true, items: [{ policyId: wide.policyId, step: "nationwide" }], fieldsToCheck: [],
        shortage: { message: "현재 확인된 정책이 많지 않아요", dataAsOf: body.dataAsOf, policyCount: 1 },
      };
      await route.fulfill({ response: res, json: body });
    });
    await fillToReview(page);
    await submitReview(page);
    await expect(page.getByText("현재 확인된 정책이 많지 않아요")).toBeVisible();
    await expect(page.getByText("예시 데이터 기준일 2026-12-01").first()).toBeVisible();
    await page.getByText(/조금 더 넓혀 본 정책 1/).click();
    await expect(page.getByText("전국 정책까지 넓혀 찾았어요")).toBeVisible();
  });

  test("AC-05-16 A가 없으면 다음 행동을 안내한다", async ({ page }) => {
    await page.route("**/api/match", async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      body.groups.A = [];
      await route.fulfill({ response: res, json: body });
    });
    await fillToReview(page);
    await submitReview(page);
    const a = page.locator("#group-A");
    await expect(a).toContainText("아직 조건을 모두 확인한 정책은 없어요");
    await expect(a.getByRole("link", { name: "정보 더 알려 주기" })).toBeVisible();
  });

  test("결과 없음: 받을 수 있는 정책이 없다고 단정하지 않는다", async ({ page }) => {
    await page.route("**/api/match", async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      body.groups = { A: [], B: [], C: [], D: [] };
      body.questions = [];
      await route.fulfill({ response: res, json: body });
    });
    await fillToReview(page);
    await submitReview(page);
    await expect(page.getByText("딱 맞는 게 없었어요")).toBeVisible();
    await expect(page.getByText("받을 수 있는 정책이 없다는 뜻은 아니에요")).toBeVisible();
  });

  test("불러오는 동안 진행 문구를 보여주고 가짜 퍼센트를 쓰지 않는다", async ({ page }) => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/match", async (route) => { await gate; await route.continue(); });
    await fillToReview(page);
    await page.getByRole("button", { name: "추천 받기" }).click();
    await expect(page.getByText("조건을 하나씩 비교하고 있어요")).toBeVisible();
    await expect(page.locator("#content")).not.toContainText("%");
    release();
    await expect(page.locator("#group-A")).toBeVisible();
  });

  test("조회 오류와 네트워크 오류를 구분하고 다시 시도할 수 있다", async ({ page }) => {
    let mode: "server" | "network" | "ok" = "server";
    await page.route("**/api/match", (route) =>
      mode === "ok" ? route.continue()
      : mode === "network" ? route.abort()
      : route.fulfill({ status: 503, json: { error: { code: "DATA_UNAVAILABLE" } } }));
    await fillToReview(page);
    await page.getByRole("button", { name: "추천 받기" }).click();
    await expect(page.getByText("맞는 정책이 없다는 뜻은 아니에요")).toBeVisible();
    mode = "network";
    await page.getByRole("button", { name: "다시 시도" }).click();
    await expect(page.getByText("인터넷 연결을 확인해 주세요")).toBeVisible();
    mode = "ok";
    await page.getByRole("button", { name: "다시 시도" }).click();
    await expect(page.locator("#group-A")).toBeVisible();
  });
});

test.describe("정책 상세·탐색", () => {
  test("AC-06-3 AC-06-5 AC-06-6 조건별 결과가 매칭과 같고 가상 정책은 신청할 수 없다", async ({ page }) => {
    await fillToReview(page);
    await submitReview(page);
    await expandAll(page);
    const response = page.waitForResponse("**/api/match");
    await page.locator('#group-B article[data-policy="M02"] h3 a').click();
    const data = (await (await response).json()) as MatchResult;
    const evaluation = Object.values(data.groups).flat()[0]!;
    for (const c of evaluation.conditions) {
      await expect(page.locator(`[data-condition="${c.conditionId}"]`)).toHaveAttribute("data-state", c.state);
    }
    await expect(page.locator('[data-condition="M02-income"]')).toContainText("확인 필요");
    await expect(page.getByText("가상 기준 중위소득 표")).toHaveCount(0);
    for (const title of ["한눈에", "신청 자격", "제외 대상", "신청 방법", "필요 서류", "담당 기관·문의처", "데이터 출처와 검증 상태"]) {
      await expect(page.getByRole("heading", { name: title })).toBeVisible();
    }
    await expect(page.getByText("확인되지 않았어요").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "가상 정책이라 신청할 수 없어요" })).toBeDisabled();
    await expect(page.locator("a[href^='http']")).toHaveCount(0);
    await expect(page.getByText("가상의 기관이에요")).toBeVisible();
    await expect(page.getByText("정부·지자체의 공식 서비스가 아니며")).toBeVisible();
  });

  test("UC-07-2 AC-06-2 정보 없이 들어오면 판정 대신 조건 확인 버튼", async ({ page }) => {
    await page.goto("/policies/M32");
    await expect(page.getByRole("link", { name: "내 조건 확인하기" })).toBeVisible();
    await expect(page.getByText("조건 충족")).toHaveCount(0);
    await expect(page.getByText("검수 전이라 확정된 조건이 아니에요").first()).toBeVisible();
    await expect(page.getByText("아직 전체 조건을 검수하지 않았어요")).toBeVisible();
  });

  // 실제 데이터가 없어 응답을 바꿔 화면의 분기만 확인한다.
  test("AC-07-1 AC-07-2 AC-07-3 AC-07-4 실제 정책이면 외부 링크, 마감이면 '공식 안내 보기'", async ({ page }) => {
    let closed = false;
    await page.route("**/api/policies/M01*", async (route) => route.fulfill({ status: 404 }));
    await page.route("**/api/policies/B01", async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      await route.fulfill({
        response: res,
        json: { ...body, isMock: false, applyUrl: "https://example.invalid/apply", ...(closed && { recruit: { ...body.recruit, status: "closed" } }) },
      });
    });
    await page.goto("/policies/B01");
    const apply = page.getByRole("link", { name: "공식 신청 홈페이지" });
    await expect(apply).toHaveAttribute("href", "https://example.invalid/apply");
    await expect(apply).toHaveAttribute("rel", "noopener noreferrer");
    await expect(apply).toHaveAttribute("target", "_blank");
    await expect(page.locator(".sticky-action")).toContainText("공식 운영기관에서 판단해요. 외부 사이트로 이동해요.");
    closed = true;
    await page.reload();
    await expect(page.getByRole("link", { name: "공식 안내 보기" })).toBeVisible();
    await expect(page.getByText("신청이 마감됐어요")).toBeVisible();
    await expect(page.getByRole("link", { name: "비슷한 분야 보기" })).toBeVisible();
    await expect(apply).toHaveCount(0);
  });

  test("EX-06-2 없는 정책", async ({ page }) => {
    await page.goto("/policies/none");
    await expect(page.getByRole("heading", { name: "정책을 찾을 수 없어요" })).toBeVisible();
  });

  test("분야 탐색·검색·필터·결과 없음, 자격 판정 없음", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "주거" }).click();
    await expect(page.getByRole("heading", { name: "주거 정책" })).toBeVisible();
    await expect(page.locator("article").first()).toBeVisible();
    await expect(page.locator("#content")).not.toContainText(/조건 충족|추가 확인 필요|조건 미충족/);
    await page.getByLabel("정책 검색어").fill("월세");
    await page.getByRole("button", { name: "검색" }).click();
    await expect(page.locator("article")).toHaveCount(1);
    await page.getByLabel("정책 검색어").fill("없는검색어");
    await page.getByRole("button", { name: "검색" }).click();
    await expect(page.getByText("조건에 맞는 예시 정책이 없어요")).toBeVisible();
    await page.getByRole("button", { name: "검색·필터 지우기" }).click();
    await expect(page.getByRole("navigation", { name: "페이지" })).toBeVisible();
  });
});

test.describe("분류별 더 보기와 배치", () => {
  const LIMIT = { A: 3, B: 3, C: 3, D: 2 } as const;
  const ids = (page: Page, g: string) =>
    page.locator(`#group-${g} article`).evaluateAll((els) => els.map((el) => el.getAttribute("data-policy")));
  const title = { A: "나에게 딱 맞는 정책", B: "확인해 보면 좋은 정책", C: "함께 살펴볼 정책", D: "앞으로 이용할 수 있는 정책" } as const;

  test("AC-05-4 AC-05-7 처음 3·3·3·2건, 더 보기·접기 후에도 전체 수와 순서가 같다", async ({ page }) => {
    await fillToReview(page);
    const data = (await (await submitReview(page)).json()) as MatchResult;
    let calls = 0;
    page.on("request", (r) => r.url().includes("/api/match") && calls++);
    for (const g of GROUPS) {
      const all = data.groups[g].map((e) => e.policyId);
      expect(all.length, g).toBeGreaterThan(LIMIT[g]);
      expect(await ids(page, g)).toEqual(all.slice(0, LIMIT[g]));
      const section = page.locator(`#group-${g}`);
      await expect(section.getByRole("heading", { level: 2 })).toHaveText(`${title[g]} ${all.length}건`);
      await expect(section).toContainText(`${all.length}건 중 ${LIMIT[g]}건 보는 중`);
      await expect(page.getByRole("navigation", { name: "추천 분류" })).toContainText(String(all.length));

      const more = section.getByRole("button", { name: `더 보기 (${all.length - LIMIT[g]}건 남음) ${title[g]}` });
      await expect(more).toHaveAttribute("aria-expanded", "false");
      await more.click();
      expect(await ids(page, g)).toEqual(all);
      const fold = section.getByRole("button", { name: `접기 ${title[g]}` });
      await expect(fold).toHaveAttribute("aria-expanded", "true");
      await fold.click();
      expect(await ids(page, g)).toEqual(all.slice(0, LIMIT[g]));
    }
    expect(calls).toBe(0);
    await expect(page.locator("details.fold[open]")).toHaveCount(0);
  });

  test("키보드로 펼치면 새 첫 카드로, 접으면 버튼에 초점이 남는다", async ({ page }) => {
    await fillToReview(page);
    const data = (await (await submitReview(page)).json()) as MatchResult;
    const section = page.locator("#group-B");
    await section.getByRole("button", { name: /더 보기/ }).focus();
    await page.keyboard.press("Enter");
    await expect(section.locator(`article[data-policy="${data.groups.B[3]!.policyId}"] h3 a`)).toBeFocused();
    const fold = section.getByRole("button", { name: /접기/ });
    await fold.focus();
    await page.keyboard.press("Space");
    await expect(section.getByRole("button", { name: /더 보기/ })).toBeFocused();
  });

  test("펼친 상태는 상세를 보고 돌아와도 유지된다", async ({ page }) => {
    await fillToReview(page);
    const data = (await (await submitReview(page)).json()) as MatchResult;
    await page.locator("#group-B").getByRole("button", { name: /더 보기/ }).click();
    await page.locator("#group-B article h3 a").last().click();
    await page.getByRole("link", { name: "추천 결과" }).click();
    await expect(page.locator("#group-B article")).toHaveCount(data.groups.B.length);
    await expect(page.locator("#group-C article")).toHaveCount(3);
  });

  const order = (page: Page) =>
    page.locator('section[id^="group-"], [data-slot="questions"]').evaluateAll((els) => els.map((el) => el.id || "questions"));

  test("요약 → A → 추가 질문 → B → C → D → 다른 지역 순서", async ({ page }) => {
    await fillToReview(page);
    await submitReview(page);
    expect(await order(page)).toEqual(["group-A", "questions", "group-B", "group-C", "group-D"]);
    const d = (await page.locator("#group-D").boundingBox())!;
    const other = (await page.getByText(/다른 지역의 지원 기회도 살펴보세요/).boundingBox())!;
    expect(other.y).toBeGreaterThan(d.y);
    // 질문에 답하지 않아도 아래 정책을 볼 수 있다.
    await page.locator("#group-C article h3 a").first().click();
    await expect(page).toHaveURL(/policies/);
  });

  test("AC-05-16 A가 없으면 이유와 B 일부를 먼저 보여준 뒤 질문한다", async ({ page }) => {
    await page.route("**/api/match", async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      body.groups.A = [];
      await route.fulfill({ response: res, json: body });
    });
    await fillToReview(page);
    await submitReview(page);
    expect(await order(page)).toEqual(["group-A", "group-B", "questions", "group-C", "group-D"]);
    await expect(page.locator("#group-A")).toContainText("모든 조건이 확인되고 관련성이 높은 정책만");
    await expect(page.locator("#group-A")).toContainText("확인이 남았거나 공고 전체를 아직 검수하지 않았어요");
    await expect(page.locator("#group-B article")).toHaveCount(3);
  });

  test("AC-13-4 답한 뒤 달라진 분류를 알리고 안내로 초점을 옮긴다", async ({ page }) => {
    await fillToReview(page);
    const before = (await (await submitReview(page)).json()) as MatchResult;
    await page.locator('[data-question="enrollmentStatus"]').getByRole("radio", { name: "다니지 않아요" }).check();
    const response = page.waitForResponse("**/api/match");
    await page.getByRole("button", { name: "답하고 다시 비교하기" }).click();
    const after = (await (await response).json()) as MatchResult;
    const flat = (r: MatchResult) => [...Object.values(r.groups).flat(), ...r.otherRegion, ...Object.values(r.excluded).flat()];
    const was = new Map(flat(before).map((e) => [e.policyId, e.group]));
    const moved = flat(after).filter((e) => was.get(e.policyId) !== e.group);
    expect(moved.length).toBeGreaterThan(0);
    const box = page.getByTestId("changed");
    await expect(box).toBeFocused();
    await expect(box).toContainText(`${moved.length}건의 분류가 바뀌었어요`);
    for (const e of moved.slice(0, 5)) await expect(box.getByRole("link", { name: e.title })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "분류가 바뀌었어요" })).toHaveCount(1);
  });

  test("입력값 비저장: 펼치기·답하기 뒤에도 저장소·쿠키·주소에 없고, 새로고침하면 사라진다", async ({ page, context }) => {
    await fillToReview(page);
    await expect(page.getByText("저장하지 않아요").first()).toBeVisible();
    await submitReview(page);
    await expandAll(page);
    await page.getByRole("button", { name: "건너뛰기" }).click();
    await expect(page.getByTestId("changed")).toBeVisible();
    await expect(page.getByText("새로고침하거나 창을 닫으면 입력과 결과가 사라져요")).toBeVisible();
    const stored = await page.evaluate(async () =>
      localStorage.length + sessionStorage.length + document.cookie.length + (await indexedDB.databases()).length);
    expect(stored).toBe(0);
    expect(await context.cookies()).toEqual([]);
    expect(page.url()).toMatch(/\/results(#.*)?$/);
    await page.reload();
    await expect(page.getByText("정보를 다시 알려 주세요")).toBeVisible();
  });
});
