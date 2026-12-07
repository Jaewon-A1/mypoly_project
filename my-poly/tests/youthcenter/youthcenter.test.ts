// 실행 (my-poly에서): npm test — 실제 API를 호출하지 않는다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import { createClient, interpret, MAX_CALLS_PER_RUN, scrub } from "../../scripts/youthcenter/client.ts";
import type { Condition } from "../../scripts/common/normalize.ts";
import { mapPolicy } from "../../scripts/youthcenter/map.ts";
import { parseYmd, recruitStatus, safeUrl, uniqueByExternalId, usableForVerdict } from "../../scripts/common/normalize.ts";

const fixture = readFileSync(new URL("../fixtures/youthcenter.synthetic.json", import.meta.url), "utf8");
const KEY = "test-secret-key/+=";
const fake = (status: number, body: string) => (async () => new Response(body, { status })) as typeof fetch;

const parsed = interpret(200, fixture);
assert.ok(parsed.ok);
const [good, vague] = parsed.records.map(mapPolicy);
const cond = (p: typeof good, kind: string) => p.conditions.filter((c) => c.kind === kind);

test("정상 응답: 본문 구조를 확인하고 담당자 성명을 버린다", () => {
  assert.equal(parsed.paging.totCount, 2);
  assert.ok(parsed.records.every((r) => !("operInstPicNm" in r) && !("sprvsnInstPicNm" in r)));
});

test("HTTP 200이어도 본문이 다르면 성공이 아니다", () => {
  const cases: [string, string][] = [
    ['{"resultCode":401}', "API_REJECTED"],
    ["<ResultVO><resultCode>200</resultCode></ResultVO>", "NOT_JSON"],
    ["<html>error</html>", "NOT_JSON"],
    ['{"resultCode":200,"result":{}}', "BAD_SHAPE"],
    ["[]", "BAD_SHAPE"],
  ];
  for (const [body, error] of cases) {
    const r = interpret(200, body);
    assert.equal(!r.ok && r.error, error, body);
  }
});

test("403, 타임아웃, 네트워크 오류를 구분하고 재시도하지 않는다", async () => {
  let attempts = 0;
  const failing = (name: string) => (async () => {
    attempts += 1;
    throw Object.assign(new Error(`https://x?apiKeyNm=${KEY}`), { name });
  }) as typeof fetch;
  const p = { pageNum: 1, pageSize: 10 };
  assert.deepEqual(await createClient(KEY, fake(403, "")).list(p), { ok: false, error: "HTTP", status: 403 });
  assert.deepEqual(await createClient(KEY, failing("TimeoutError")).list(p), { ok: false, error: "TIMEOUT" });
  assert.deepEqual(await createClient(KEY, failing("TypeError")).list(p), { ok: false, error: "NETWORK" });
  assert.equal(attempts, 2);
});

test("호출 상한과 키 없음", async () => {
  const client = createClient(KEY, fake(200, fixture));
  for (let i = 0; i < MAX_CALLS_PER_RUN; i++) assert.ok((await client.list({ pageNum: 1, pageSize: 10 })).ok);
  const over = await client.list({ pageNum: 1, pageSize: 10 });
  assert.equal(!over.ok && over.error, "CALL_LIMIT");
  const noKey = await createClient(undefined, fake(200, fixture)).list({ pageNum: 1, pageSize: 10 });
  assert.equal(!noKey.ok && noKey.error, "NO_KEY");
});

test("응답이 키를 되돌려 줘도 결과에 남지 않는다", async () => {
  const echo = fixture.replace("가상 설명", `echo ${KEY} ${encodeURIComponent(KEY)}`);
  const r = await createClient(KEY, fake(200, echo)).list({ pageNum: 1, pageSize: 10 });
  const out = JSON.stringify(r);
  assert.ok(!out.includes(KEY) && !out.includes(encodeURIComponent(KEY)));
  assert.equal(scrub("a", ""), "a");
});

test("코드표로 뜻이 확인되는 조건만 판정에 쓴다", () => {
  assert.deepEqual(cond(good, "employment")[0]!.value, { allowed: ["미취업자"] });
  assert.ok(usableForVerdict(cond(good, "employment")[0]!));
  assert.equal(cond(good, "income")[0]!.constraintState, "none");
  assert.equal(cond(good, "exclusion")[0]!.constraintState, "none");
});

// D-33으로 변경: 이전 테스트는 연령 플래그 N과 zipCd를 판정 가능(specified)으로 기대했다.
test("T-71 T-72 연령: 플래그가 N이어도 충족·미충족의 근거가 아니다", () => {
  for (const flag of ["N", "Y", ""]) {
    const age: Condition = cond(mapPolicy({ ...parsed.records[0], sprtTrgtAgeLmtYn: flag }), "age")[0]!;
    assert.equal(age.constraintState, "unknown", flag);
    assert.equal(age.assumed, true);
    assert.ok(!usableForVerdict(age));
    assert.deepEqual(age.value, { min: 19, max: 34, flag: flag || null });
  }
  assert.ok(good.flags.includes("AGE_UNCONFIRMED"));
});

test("T-74 T-75 지역: zipCd는 참고 신호일 뿐 거주 조건이 아니다", () => {
  for (const p of [good, vague]) {
    const region = cond(p, "residence")[0]!;
    assert.equal(region.constraintState, "unknown");
    assert.ok(!usableForVerdict(region));
    assert.ok(!("basis" in (region.value ?? {})) && !("codes" in (region.value ?? {})));
  }
  assert.deepEqual(cond(good, "residence")[0]!.value, { regionSignal: ["41171", "41173"], complete: true });
  assert.ok(vague.flags.includes("REGION_REVIEW"));
});

test("어떤 입력에서도 연령·지역은 판정에 쓸 수 없다", () => {
  const variants = [
    {}, { sprtTrgtMinAge: "0", sprtTrgtMaxAge: "0" }, { sprtTrgtMinAge: "40", sprtTrgtMaxAge: "20" },
    { zipCd: "" }, { zipCd: "abc" }, { zipCd: "41171,bad" },
  ];
  for (const v of variants) {
    const p = mapPolicy({ ...parsed.records[0], ...v });
    for (const c of [...cond(p, "age"), ...cond(p, "residence")]) assert.ok(!usableForVerdict(c), JSON.stringify(v));
  }
});

test("누락·모호한 값은 '제한 없음'으로 만들지 않는다", () => {
  assert.equal(cond(vague, "age")[0].constraintState, "unknown");
  assert.equal(cond(vague, "residence")[0].constraintState, "unknown");
  assert.equal(cond(vague, "income")[0].constraintState, "text_only");
  assert.equal(cond(vague, "employment")[0].constraintState, "text_only");
  assert.equal(cond(vague, "household")[0].constraintState, "unknown");
  assert.equal(cond(vague, "exclusion")[0].constraintState, "text_only");
  assert.ok(cond(vague, "other").some((c) => c.sensitive));
});

test("필수 값이 없거나 승인되지 않은 정책은 게시하지 않는다", () => {
  assert.equal(good.publishState, "published");
  assert.equal(vague.publishState, "held");
  assert.ok(vague.flags.includes("SOURCE_URL_MISSING") && vague.flags.includes("CATEGORY_UNMAPPED"));
  assert.equal(mapPolicy({ ...parsed.records[0], plcyAprvSttsCd: "0044001" }).publishState, "held");
  assert.equal(good.completeness, "partial");
  assert.equal(good.contact, null);
});

test("날짜와 URL 검증", () => {
  assert.equal(parseYmd("20260229"), null);
  assert.equal(parseYmd("20280229"), "2028-02-29");
  assert.equal(parseYmd("2026-01-01"), null);
  assert.equal(vague.applyPeriod.type, "unknown");
  assert.ok(vague.flags.includes("PERIOD_INVALID"));
  assert.equal(good.applyUrl, null);
  assert.ok(good.flags.includes("APPLY_URL_INVALID"));
  assert.equal(safeUrl("javascript:alert(1)"), null);
});

test("모집 상태는 코드가 아니라 기간과 기준일로 계산한다", () => {
  assert.equal(recruitStatus(good.applyPeriod, "2026-10-31"), "upcoming");
  assert.equal(recruitStatus(good.applyPeriod, "2026-12-31"), "open");
  assert.equal(recruitStatus(good.applyPeriod, "2027-01-01"), "closed");
  assert.equal(recruitStatus(vague.applyPeriod, "2026-12-07"), "unknown");
});

test("같은 원본 ID는 중복 저장하지 않는다", () => {
  assert.equal(uniqueByExternalId([good, vague, { ...good, title: "갱신" }]).length, 2);
});
