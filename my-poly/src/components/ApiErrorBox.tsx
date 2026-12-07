"use client";
// ST-07 정책 조회 오류, ST-13 네트워크 오류. "맞는 정책 없음"과 구분한다.
import type { ReactNode } from "react";
import type { ApiError } from "./useApi.ts";
import { StateBox } from "./ui.tsx";

export function ApiErrorBox({ error, onRetry, children }: { error: ApiError; onRetry: () => void; children?: ReactNode }) {
  const network = error === "network";
  return (
    <StateBox alert title={network ? "인터넷 연결을 확인해 주세요" : "정책 정보를 불러오지 못했어요"}>
      <p>{network ? "입력한 내용은 이 화면에 그대로 있어요." : "맞는 정책이 없다는 뜻은 아니에요."}</p>
      <button type="button" className="btn" onClick={onRetry}>다시 시도</button>
      {children}
    </StateBox>
  );
}
