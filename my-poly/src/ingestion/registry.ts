// 출처 등록부와 단계별 권한 검사 (fallback 4절). 기본값은 모두 불허다.
import { type Permission, permissionSchema, type Source, sourceSchema, type SourceInput } from "../domain/model/source.ts";
import type { z } from "zod";

export type PermissionChange = {
  sourceId: string;
  permission: Permission;
  status: Source["permissions"][Permission] extends infer P ? (P extends { status: infer S } ? S : never) : never;
  evidence: string | null;
  checkedAt: string | null;
};

export function createRegistry(inputs: SourceInput[]) {
  const sources = new Map<string, Source>(inputs.map((i) => [i.id, sourceSchema.parse(i)]));
  const history: PermissionChange[] = [];

  /** 모르는 출처, 꺼진 출처, 확인되지 않은 권한은 모두 불허 */
  const can = (sourceId: string, permission: Permission): boolean => {
    const s = sources.get(sourceId);
    return !!s && s.enabled && s.permissions[permission]?.status === "allowed";
  };

  /** 공개하려면 수집·저장·가공·게시 권한이 지금 모두 있어야 한다 (D-80). DB의 published 뷰와 같은 조건 */
  const canServe = (sourceId: string): boolean =>
    (["collect", "store", "process", "publish"] as const).every((p) => can(sourceId, p));

  return {
    can,
    canServe,
    get: (sourceId: string) => sources.get(sourceId),
    list: () => [...sources.values()],
    history: () => [...history],
    setEnabled(sourceId: string, enabled: boolean) {
      const s = sources.get(sourceId);
      if (s) sources.set(sourceId, { ...s, enabled });
    },
    setPermission(sourceId: string, permission: Permission, value: z.input<typeof permissionSchema>) {
      const s = sources.get(sourceId);
      if (!s) throw new Error("등록되지 않은 출처");
      const next = permissionSchema.parse(value);
      sources.set(sourceId, { ...s, permissions: { ...s.permissions, [permission]: next } });
      history.push({ sourceId, permission, status: next.status, evidence: next.evidence, checkedAt: next.checkedAt });
    },
  };
}
export type Registry = ReturnType<typeof createRegistry>;

/**
 * 실제 출처. 2026-12-07 현재 allowed인 권한은 하나도 없고 모두 꺼져 있다 (fallback 1.2·2절).
 * 권한을 바꾸려면 근거와 확인일이 필요하다. 문의 현황은 docs/inquiries.md.
 */
export const REAL_SOURCES: SourceInput[] = [
  ["S01", "온통청년", "conflicting"],
  ["S02", "정부24 공공서비스(혜택)", "conflicting"],
  ["S03", "복지로", "unconfirmed"],
  ["S04", "K-Startup", "conflicting"],
  ["W07", "한국장학재단 학자금지원정보", "conflicting"],
  ["F01", "중소기업지원사업목록", "unconfirmed"],
].map(([id, name, status]) => ({
  id: id!,
  name: name!,
  authority: 2,
  permissions: { publish: { status: status as "conflicting" | "unconfirmed" } },
}));
