// 같은 조회의 병합 (phase-a-plan 2절). 매개변수가 없는 읽기 하나에만 쓴다.
// 요청은 자기가 도착한 뒤에 시작한 읽기의 결과만 받는다. 그래서 중단·철회가 커밋된 뒤의 요청은 이전 내용을 받지 않는다.
// 끝난 결과는 보관하지 않으며, 실행 중 하나와 대기 하나만 있다.

export function coalesce<T>(read: () => Promise<T>, unavailable: T, limitMs: number): () => Promise<T> {
  let running: Promise<T> | null = null;
  let queued: Promise<T> | null = null;

  /** 상한을 넘으면 unavailable. 늦게 온 결과는 버린다. */
  function within(work: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    const limit = new Promise<T>((done) => (timer = setTimeout(done, limitMs, unavailable)));
    return Promise.race([work, limit]).finally(() => clearTimeout(timer));
  }

  function start(): Promise<T> {
    const current = within(new Promise<T>((done) => done(read())).catch(() => unavailable)).finally(() => {
      if (running === current) running = null;
    });
    running = current;
    return current;
  }

  return () => {
    if (!running) return start();
    if (!queued) {
      // 지금 읽기는 이 요청보다 먼저 시작했으므로 다음 읽기를 기다린다.
      queued = running.then(() => {
        queued = null;
        return start();
      });
    }
    // 기다리는 시간까지 합쳐 도착부터 상한을 넘기지 않는다.
    return within(queued);
  };
}
