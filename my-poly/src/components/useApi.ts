"use client";
// 내부 API 호출. 네트워크 오류와 서버 오류를 구분하고, 다시 부르는 동안 이전 결과를 유지한다.
import { useCallback, useEffect, useState } from "react";

export type ApiError = "network" | "not_found" | "server";
type State<T> = { key: string | null; data: T | null; error: ApiError | null };

export function useApi<T>(url: string | null, body?: string) {
  const [attempt, setAttempt] = useState(0);
  const key = url === null ? null : `${attempt}|${url}|${body ?? ""}`;
  const [state, setState] = useState<State<T>>({ key: null, data: null, error: null });

  useEffect(() => {
    if (url === null) return;
    const controller = new AbortController();
    const done = (next: Omit<State<T>, "key">) => {
      if (!controller.signal.aborted) setState({ key, ...next });
    };
    fetch(url, {
      signal: controller.signal,
      ...(body !== undefined && { method: "POST", headers: { "Content-Type": "application/json" }, body }),
    }).then(
      async (res) => {
        if (!res.ok) {
          // 본문을 읽지 않으면 연결이 끝나지 않은 채 남는다.
          await res.arrayBuffer().catch(() => {});
          return done({ data: null, error: res.status === 404 ? "not_found" : "server" });
        }
        try {
          done({ data: (await res.json()) as T, error: null });
        } catch {
          done({ data: null, error: "server" });
        }
      },
      () => done({ data: null, error: "network" }),
    );
    return () => controller.abort();
  }, [key, url, body]);

  const loading = key !== null && state.key !== key;
  return {
    data: state.data,
    error: loading ? null : state.error,
    loading,
    retry: useCallback(() => setAttempt((n) => n + 1), []),
  };
}
