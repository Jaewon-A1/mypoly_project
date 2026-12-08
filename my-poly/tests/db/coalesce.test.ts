// QAC-1~3: 같은 조회의 병합. 읽기는 손으로 끝내며 시간·순서를 정확히 통제한다.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { coalesce } from "../../src/server/repositories/coalesce.ts";

type Read = { done: (value: string) => void; fail: () => void };
let reads: Read[];
const read = () => new Promise<string>((done, fail) => reads.push({ done, fail: () => fail(new Error("가상 실패")) }));
const load = () => coalesce(read, "사용 불가", 12_000);
const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  reads = [];
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("같은 조회 병합", () => {
  test("QAC-1 동시 요청 100개는 읽기를 2번만 일으키고, 결과를 보관하지 않는다", async () => {
    const run = load();
    const results = Array.from({ length: 100 }, run);
    expect(reads).toHaveLength(1);
    reads[0]!.done("A");
    await flush();
    expect(reads).toHaveLength(2);
    reads[1]!.done("B");
    expect(await Promise.all(results)).toEqual(["A", ...Array(99).fill("B")]);
    // 끝난 뒤의 요청은 새로 읽는다 (캐시 없음).
    const later = run();
    expect(reads).toHaveLength(3);
    reads[2]!.done("C");
    expect(await later).toBe("C");
  });

  test("QAC-2 읽는 중에 도착한 요청은 그 결과를 받지 않고, 도착 뒤에 시작한 읽기를 받는다", async () => {
    const run = load();
    const first = run();
    // 첫 읽기가 시작된 뒤 게시가 중단됐다.
    const state = "중단";
    const after = run();
    reads[0]!.done("공개");
    await flush();
    reads[1]!.done(state);
    expect(await first).toBe("공개");
    expect(await after).toBe("중단");
  });

  test("QAC-3 실패는 그때 기다린 요청에만 돌려주고 상태를 비운다", async () => {
    const run = load();
    const first = run();
    const second = run();
    reads[0]!.fail();
    expect(await first).toBe("사용 불가");
    await flush();
    reads[1]!.done("B");
    expect(await second).toBe("B");
    const third = run();
    reads[2]!.done("C");
    expect(await third).toBe("C");
  });

  test("QAC-3 응답 없는 읽기는 상한 뒤에 사용 불가가 되고, 늦은 응답은 버린다", async () => {
    const run = load();
    const stuck = run();
    // 6초 뒤에 도착한 요청은 자기 상한(18초) 안에 다음 읽기의 결과를 받을 수 있다.
    await vi.advanceTimersByTimeAsync(6_000);
    const waiting = run();
    await vi.advanceTimersByTimeAsync(6_000);
    expect(await stuck).toBe("사용 불가");
    expect(reads).toHaveLength(2);
    reads[0]!.done("늦은 결과");
    reads[1]!.done("B");
    expect(await waiting).toBe("B");
    // 대기하던 요청도 도착부터 상한을 넘겨 기다리지 않는다.
    const a = run();
    const b = run();
    await vi.advanceTimersByTimeAsync(12_000);
    expect(await a).toBe("사용 불가");
    expect(await b).toBe("사용 불가");
  });

  test("읽기가 즉시 던져도 상태가 남지 않는다", async () => {
    let broken = true;
    const run = coalesce(() => {
      if (broken) throw new Error("가상");
      return Promise.resolve("ok");
    }, "사용 불가", 12_000);
    expect(await run()).toBe("사용 불가");
    broken = false;
    expect(await run()).toBe("ok");
  });
});
