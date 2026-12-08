// 실제 DB 모드: 권한 철회, DB 중단, 복구가 화면에 나타나는지 확인한다. 가상 데이터만 쓴다.
import { execFileSync } from "node:child_process";
import pg from "pg";
import { ADMIN_URL } from "../../scripts/db/local.ts";
import { container } from "../../scripts/db/target.ts";
import { expect, fillToReview, submitReview, test } from "../e2e/fixtures.ts";

const CONTAINER = container("db");
const UNAVAILABLE = "지금은 정책 정보를 불러올 수 없어요";

test.describe.configure({ mode: "serial" });

async function admin<T>(work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: ADMIN_URL });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}
const publish = (status: string) => admin((c) => c.query("update mypoly.source_permissions set status = $1 where source_id = 'MOCK-B' and permission = 'publish'", [status]));
const count = async (text: Promise<string>) => Number(/가상 정책 (\d+)건/.exec(await text)?.[1] ?? 0);

test.afterAll(async () => {
  execFileSync("docker", ["start", CONTAINER]);
  await expect.poll(() => publish("allowed").then(() => true, () => false), { timeout: 60_000 }).toBe(true);
});

test("DB 모드에서는 상담을 켜도 열리지 않는다", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "빠른 정책 찾기", exact: true })).toBeVisible();
  await expect(page.getByLabel("내 상황")).toHaveCount(0);
});

test("게시 권한 철회가 다음 화면에 반영되고 상세도 열리지 않는다", async ({ page, request }) => {
  await page.goto("/");
  const before = await count(page.locator("#content").innerText());
  expect(before).toBeGreaterThan(0);
  const ids = (await admin((c) => c.query("select id from mypoly.published_policies where source_id = 'MOCK-B' order by id"))).rows.map((r) => r.id as string);
  let target = "";
  for (const id of ids) if (!target && (await request.get(`/api/policies/${id}`)).ok()) target = id;
  expect(target).not.toBe("");

  await publish("forbidden");
  try {
    await page.reload();
    expect(await count(page.locator("#content").innerText())).toBeLessThan(before);
    await page.goto(`/policies/${target}`);
    await expect(page.getByRole("heading", { name: "정책을 찾을 수 없어요" })).toBeVisible();
  } finally {
    await publish("allowed");
  }
  await page.goto("/");
  expect(await count(page.locator("#content").innerText())).toBe(before);
});

test("DB가 멈추면 안내와 503만 나오고 Mock으로 대신하지 않으며, 재시작하면 복구된다", async ({ page, request }) => {
  test.setTimeout(180_000);
  await page.goto("/");
  const before = await count(page.locator("#content").innerText());
  await fillToReview(page);
  execFileSync("docker", ["stop", CONTAINER]);

  await page.getByRole("button", { name: "추천 받기" }).click();
  await expect(page.getByText("맞는 정책이 없다는 뜻은 아니에요")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("article")).toHaveCount(0);
  const api = await request.get("/api/policies", { timeout: 30_000 });
  expect(api.status()).toBe(503);
  expect(await api.text()).not.toMatch(/postgres|mypoly_app|5432[0-9]|\[가상\]/);
  await page.goto("/policies/B01");
  await expect(page.locator("#content")).not.toContainText("[가상]");
  await page.goto("/");
  await expect(page.getByText(UNAVAILABLE)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#content")).not.toContainText(/가상 정책 \d+건/);

  execFileSync("docker", ["start", CONTAINER]);
  await expect.poll(async () => (await request.get("/api/policies", { timeout: 30_000 })).status(), { timeout: 90_000 }).toBe(200);
  await page.reload();
  expect(await count(page.locator("#content").innerText())).toBe(before);
  await fillToReview(page);
  await submitReview(page);
  await expect(page.locator("#group-A")).toBeVisible();
});
