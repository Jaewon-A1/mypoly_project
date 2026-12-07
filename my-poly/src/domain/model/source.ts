// 데이터 출처와 이용 권한 모델 (data-source-fallback-spec 1절). 확인되지 않은 권한은 불허다.
import { z } from "zod";
import { dateSchema } from "./common.ts";

export const PERMISSIONS = ["collect", "store", "process", "ai_transfer", "publish", "commercial"] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const permissionSchema = z
  .strictObject({
    status: z.enum(["allowed", "conflicting", "unconfirmed", "forbidden"]),
    evidence: z.string().min(1).nullable().default(null),
    checkedAt: dateSchema.nullable().default(null),
    checkedByRole: z.string().nullable().default(null),
    conditions: z.string().nullable().default(null),
  })
  // AC-17-5
  .refine((p) => p.status !== "allowed" || (p.evidence !== null && p.checkedAt !== null), "allowed에는 근거와 확인일이 필요함");

export const sourceSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string().min(1),
  isMock: z.boolean().default(false),
  enabled: z.boolean().default(false),
  /** 충돌 시 우선순위. 클수록 우선: 3 운영기관 공고, 2 공식 API·파일, 1 통합 포털 2차 정보 */
  authority: z.number().int().min(1).max(3).default(1),
  permissions: z.partialRecord(z.enum(PERMISSIONS), permissionSchema).default({}),
});
export type Source = z.infer<typeof sourceSchema>;
export type SourceInput = z.input<typeof sourceSchema>;
