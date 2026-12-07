// 온통청년 청년정책 API 호출 (서버·스크립트 전용).
// 인증키가 URL에 들어가므로 URL과 원본 오류 객체를 절대 밖으로 내보내지 않는다.

export const ENDPOINT = "https://www.youthcenter.go.kr/go/ythip/getPlcy";
export const MAX_CALLS_PER_RUN = 3;
export const TIMEOUT_MS = 15_000;
/** 담당자 성명 필드는 받자마자 버린다 (data-schema 2절). */
export const PERSONAL_FIELDS = ["sprvsnInstPicNm", "operInstPicNm"];

export type ApiError =
  | "NO_KEY" | "CALL_LIMIT" | "TIMEOUT" | "NETWORK" | "HTTP" | "NOT_JSON" | "API_REJECTED" | "BAD_SHAPE";

export type Paging = { totCount: number; pageNum: number; pageSize: number };
export type PolicyRecord = Record<string, unknown>;
export type ApiResult =
  | { ok: true; status: number; paging: Paging; records: PolicyRecord[] }
  | { ok: false; error: ApiError; status?: number; resultCode?: number };

export function scrub(text: string, secret: string): string {
  if (!secret) return text;
  return text.split(secret).join("***").split(encodeURIComponent(secret)).join("***");
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** HTTP 200만으로 성공 처리하지 않는다. 본문 구조까지 확인한다. */
export function interpret(status: number, body: string): ApiResult {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return { ok: false, error: status === 200 ? "NOT_JSON" : "HTTP", status };
  }
  if (!isObject(json)) return { ok: false, error: "BAD_SHAPE", status };
  const resultCode = typeof json.resultCode === "number" ? json.resultCode : undefined;
  if (status !== 200) return { ok: false, error: "HTTP", status, resultCode };
  if (resultCode !== 200) return { ok: false, error: "API_REJECTED", status, resultCode };
  const result = json.result;
  if (!isObject(result)) return { ok: false, error: "BAD_SHAPE", status };
  // "pagging"은 API의 실제 철자다.
  const paging = result.pagging;
  const list = result.youthPolicyList;
  if (!isObject(paging) || !Array.isArray(list) || !list.every(isObject)) {
    return { ok: false, error: "BAD_SHAPE", status };
  }
  const records = list.map((r) =>
    Object.fromEntries(Object.entries(r).filter(([k]) => !PERSONAL_FIELDS.includes(k))),
  );
  return {
    ok: true,
    status,
    paging: { totCount: Number(paging.totCount), pageNum: Number(paging.pageNum), pageSize: Number(paging.pageSize) },
    records,
  };
}

/** 실행당 호출 상한이 있고 재시도하지 않는다. */
export function createClient(apiKey: string | undefined, fetchImpl: typeof fetch = fetch) {
  let calls = 0;
  return {
    get calls() {
      return calls;
    },
    async list(params: { pageNum: number; pageSize: number; zipCd?: string }): Promise<ApiResult> {
      if (!apiKey) return { ok: false, error: "NO_KEY" };
      if (calls >= MAX_CALLS_PER_RUN) return { ok: false, error: "CALL_LIMIT" };
      calls += 1;
      const url = new URL(ENDPOINT);
      url.searchParams.set("apiKeyNm", apiKey);
      url.searchParams.set("rtnType", "json");
      url.searchParams.set("pageNum", String(params.pageNum));
      url.searchParams.set("pageSize", String(params.pageSize));
      if (params.zipCd) url.searchParams.set("zipCd", params.zipCd);
      try {
        const res = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "error" });
        return interpret(res.status, scrub(await res.text(), apiKey));
      } catch (e) {
        const name = e instanceof Error ? e.name : "";
        return { ok: false, error: name === "TimeoutError" ? "TIMEOUT" : "NETWORK" };
      }
    },
  };
}
