// 검수 앱의 서버 계층을 실제 로컬 DB와 검수 계정으로 확인한다 (가상 데이터). `npm run test:supabase`
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { CHECKLIST } from "../../admin/checklist.ts";
import { execute } from "../../admin/server/actions.ts";
import { listPolicies, listSources, overview, PAGE_SIZE, policyDetail } from "../../admin/server/repository.ts";
import { loadReviewDemo, REVIEW_LOGIN, reviewerUrl } from "../../scripts/db/review.ts";
import { type Clone, cloneDatabase } from "./clone.ts";

let db: Clone;
let owner: pg.Client;
const checklist = Object.fromEntries(Object.keys(CHECKLIST).map((k) => [k, true]));

beforeAll(async () => {
  db = await cloneDatabase("mypoly_admin_check");
  owner = await db.connect();
  await loadReviewDemo(db.url());
  process.env.REVIEW_DATABASE_URL = await reviewerUrl(db.url());
});
afterAll(async () => {
  await (globalThis as { mypolyReviewPool?: pg.Pool }).mypolyReviewPool?.end();
  await db.close();
});

const detail = async (id: string) => (await policyDetail(id))!;
const draftOf = async (id: string) => (await detail(id)).draft!;
const ref = async (id: string) => {
  const d = await draftOf(id);
  return { draftId: d.id, version: d.version };
};
const unconfirmed = async (id: string) => (await draftOf(id)).content.conditions.filter((c) => c.node_type === "condition" && c.verification_level! < 4).length;
const publicTitle = async (id: string) => (await owner.query("select title from mypoly.published_policies where id = $1", [id])).rows[0]?.title ?? null;
const start = async (id: string) => execute({ type: "start", policyId: id, revision: (await detail(id)).revision });
const approveCondition = async (id: string, conditionId: string, confirmed = true) =>
  execute({ type: "reviewCondition", ...(await ref(id)), conditionId, result: "approved", sourceConfirmed: confirmed, reason: "" });

test("검수 계정은 역할을 바꾸지 않으면 아무것도 읽지 못하고, 권한·소유자 역할이 될 수 없다", async () => {
  const client = new pg.Client({ connectionString: process.env.REVIEW_DATABASE_URL });
  await client.connect();
  try {
    await expect(client.query("select * from mypoly.policies")).rejects.toMatchObject({ code: "42501" });
    for (const role of ["postgres", "mypoly_ingest", "service_role"]) await expect(client.query(`set role ${role}`), role).rejects.toMatchObject({ code: "42501" });
    for (const role of ["mypoly_editor", "mypoly_reviewer", "mypoly_publisher"]) {
      await client.query(`set role ${role}`);
      await expect(client.query("update mypoly.source_permissions set status = 'allowed'"), role).rejects.toMatchObject({ code: "42501" });
      await expect(client.query("update mypoly.policies set publish_state = 'published'"), role).rejects.toMatchObject({ code: "42501" });
    }
    expect((await client.query("select rolsuper, rolbypassrls from pg_roles where rolname = $1", [REVIEW_LOGIN])).rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
  } finally {
    await client.end();
  }
});

describe("조회", () => {
  test("목록은 서버에서 거르고 한 쪽만 돌려준다", async () => {
    const first = await listPolicies({}, 1);
    expect(first.items.length).toBe(PAGE_SIZE);
    expect(first.total).toBeGreaterThan(PAGE_SIZE);
    expect((await listPolicies({}, 2)).items[0]!.id).not.toBe(first.items[0]!.id);
    expect((await listPolicies({ q: "면접 준비" }, 1)).items.map((i) => i.id)).toContain("DEMO1");
    for (const item of (await listPolicies({ category: "housing" }, 1)).items) expect(item.category).toBe("housing");
    for (const item of (await listPolicies({ publish: "held" }, 1)).items) expect(item.publishState).toBe("held");
    expect(first.items.every((i) => i.recruit !== "closed")).toBe(true);
    expect(first.items.map((i) => i.tier)).toEqual([...first.items.map((i) => i.tier)].sort());
  });

  test("대시보드의 숫자는 DB의 집계와 같다", async () => {
    const { counts } = await overview();
    const one = async (sql: string) => (await owner.query(`select count(*)::int as n from ${sql}`)).rows[0].n as number;
    expect(counts.total).toBe(await one("mypoly.policies"));
    expect(counts.visible).toBe(await one("mypoly.published_policies"));
    expect(counts.held).toBe(await one("mypoly.policies where publish_state = 'held'"));
    expect(counts.reviewDone).toBe(await one("mypoly.policies where review_status = 'done'"));
  });

  test("출처 권한은 가상 출처로 표시되고 여섯 권한을 보여준다", async () => {
    const sources = await listSources();
    expect(sources.every((s) => s.isMock)).toBe(true);
    expect(sources.find((s) => s.id === "MOCK-A")!.permissions).toHaveLength(6);
  });
});

describe("검수에서 게시까지", () => {
  test("잘못된 값은 저장하지 않고, 낡은 버전은 충돌로 알린다", async () => {
    expect(await start("DEMO1")).toEqual({ status: 200 });
    const before = await draftOf("DEMO1");
    const save = (value: string) => execute({
      type: "save", policyId: "DEMO1", draftId: before.id, version: before.version,
      condition: { conditionId: "DEMO1-age", constraintState: "specified", value, originalText: "[가상]", evidence: JSON.stringify([{ quote: "만 19세 이상 34세 이하", sourceField: "지원 대상" }]) },
    });
    for (const bad of ['{"min": 40, "max": 20}', "{", "", '{"min": 19, "nickname": 1}']) expect((await save(bad)).status, bad).toBe(422);
    expect((await draftOf("DEMO1")).version).toBe(before.version);
    expect(await save('{"min": 19, "max": 39}')).toEqual({ status: 200 });
    expect(await save('{"min": 19, "max": 29}')).toMatchObject({ status: 409 });
  });

  test("근거가 원문에 없거나 대조 확인이 없으면 승인하지 않는다", async () => {
    expect(await approveCondition("DEMO1", "DEMO1-age", false)).toMatchObject({ status: 422 });
    // 근거가 없는 조건
    expect(await approveCondition("DEMO1", "DEMO1-job")).toMatchObject({ status: 422 });
    const d = await draftOf("DEMO1");
    await execute({
      type: "save", policyId: "DEMO1", draftId: d.id, version: d.version,
      condition: { conditionId: "DEMO1-job", constraintState: "text_only", value: "", originalText: "[가상]", evidence: JSON.stringify([{ quote: "원문에 없는 문장", sourceField: "지원 대상" }]) },
    });
    expect(await approveCondition("DEMO1", "DEMO1-job")).toMatchObject({ status: 422, message: expect.stringContaining("원문 항목에 그대로") });
    expect(await approveCondition("DEMO1", "DEMO1-age")).toEqual({ status: 200 });
  });

  test("최초 공개: 검수 전 게시 거절 → 검수 완료(미공개) → 게시 승인 후 공개", async () => {
    const approve = async () => execute({ type: "approve", ...(await ref("DEMO1")), revision: (await detail("DEMO1")).revision, confirm: true });
    expect(await approve()).toMatchObject({ status: 422 });
    expect(await execute({ type: "submit", ...(await ref("DEMO1")) })).toEqual({ status: 200 });
    const n = await unconfirmed("DEMO1");
    expect(n).toBeGreaterThan(0);
    // 확인 항목이 하나라도 빠지면 서버가 거절한다.
    expect(await execute({ type: "completeReview", ...(await ref("DEMO1")), unconfirmed: n, complete: false, confirm: true, checklist: { ...checklist, missing: false } })).toMatchObject({ status: 400 });
    expect(await execute({ type: "completeReview", ...(await ref("DEMO1")), unconfirmed: n + 1, complete: false, confirm: true, checklist })).toMatchObject({ status: 409 });
    expect(await execute({ type: "completeReview", ...(await ref("DEMO1")), unconfirmed: n, complete: true, confirm: true, checklist })).toMatchObject({ status: 422 });
    expect(await execute({ type: "completeReview", ...(await ref("DEMO1")), unconfirmed: n, complete: false, confirm: true, checklist })).toEqual({ status: 200 });
    expect(await publicTitle("DEMO1")).toBeNull();
    expect(await approve()).toEqual({ status: 200 });
    expect(await publicTitle("DEMO1")).toContain("면접 준비");
    const kinds = (await detail("DEMO1")).history.map((h) => h.kind);
    for (const kind of ["created", "saved", "condition_approved", "submitted", "reviewed", "approved", "publish_published"]) expect(kinds).toContain(kind);
  });

  test("수정 중에는 기존 공개본이 보이고, 보류·중단은 즉시 반영된다", async () => {
    const before = await publicTitle("M02");
    await start("M02");
    const d = await draftOf("M02");
    expect(await execute({ type: "save", policyId: "M02", ...(await ref("M02")), fields: { title: "[가상] 고친 제목", summary: "", benefitText: "", applyMethod: "", periodType: "always", start: "", end: "" } })).toEqual({ status: 200 });
    expect(await publicTitle("M02")).toBe(before);
    expect(d.state).toBe("draft");
    expect(await execute({ type: "stop", policyId: "M02", to: "withdrawn", reason: " ", confirm: true })).toMatchObject({ status: 422 });
    expect(await execute({ type: "stop", policyId: "M02", to: "withdrawn", reason: "[가상] 오류", confirm: true })).toEqual({ status: 200 });
    expect(await publicTitle("M02")).toBeNull();
    expect((await draftOf("M02")).stale).toBe(true);
  });

  test("게시 권한이 없는 출처의 초안은 게시할 수 없다", async () => {
    await start("DEMO2");
    await execute({ type: "submit", ...(await ref("DEMO2")) });
    await execute({ type: "completeReview", ...(await ref("DEMO2")), unconfirmed: await unconfirmed("DEMO2"), complete: false, confirm: true, checklist });
    await owner.query("update mypoly.source_permissions set status = 'forbidden' where source_id = 'MOCK-A' and permission = 'publish'");
    try {
      expect(await execute({ type: "approve", ...(await ref("DEMO2")), revision: (await detail("DEMO2")).revision, confirm: true }))
        .toMatchObject({ status: 403, message: expect.stringContaining("이용 권한") });
    } finally {
      await owner.query("update mypoly.source_permissions set status = 'allowed' where source_id = 'MOCK-A' and permission = 'publish'");
    }
    expect(await publicTitle("DEMO2")).toBeNull();
  });

  test("알 수 없는 동작과 확인 없는 게시는 거절한다", async () => {
    for (const input of [{ type: "grant" }, { type: "approve", draftId: 1, version: 1, revision: 0 }, null, { type: "start", policyId: "M02", revision: 0, extra: 1 }]) {
      expect(await execute(input)).toMatchObject({ status: 400 });
    }
  });
});
