// 어느 로컬 DB를 쓰는가. 개발(수동 검수) DB와 자동 시험 DB는 컨테이너·볼륨·클러스터가 따로다.
// 운영 DB는 아직 없으며 이 코드로는 접속하지 않는다.
export const TARGETS = {
  dev: { name: "dev", projectId: "my-poly", dbPort: 54322, apiPort: 54321, poolerPort: 54329 },
  // 방화벽 차단 규칙(54320-54329) 안의 포트를 쓴다.
  test: { name: "test", projectId: "my-poly-test", dbPort: 54324, apiPort: 54323, poolerPort: 54325 },
} as const;
export type TargetName = keyof typeof TARGETS;

export function targetFrom(value: string | undefined): (typeof TARGETS)[TargetName] {
  if (value === undefined || value === "" || value === "dev") return TARGETS.dev;
  if (value === "test") return TARGETS.test;
  // 알 수 없는 값을 개발 DB로 취급하지 않는다.
  throw new Error("MYPOLY_DB_TARGET은 dev 또는 test");
}

export const target = targetFrom(process.env.MYPOLY_DB_TARGET);
export const TEST_WORKDIR = ".supabase-test";
export const container = (service: "db" | "pooler" | "kong" | "rest", projectId: string = target.projectId) => `supabase_${service}_${projectId}`;
// Supabase CLI의 로컬 기본 계정이며 비밀값이 아니다. 127.0.0.1에서만 쓴다.
export const adminUrl = (port: number = target.dbPort) => `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`;
