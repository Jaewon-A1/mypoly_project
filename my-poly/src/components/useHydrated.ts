"use client";
// 화면이 반응할 준비가 되기 전의 입력·클릭은 사라지므로, 준비 여부를 알려준다.
import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

export function useHydrated(): boolean {
  return useSyncExternalStore(subscribe, () => true, () => false);
}
