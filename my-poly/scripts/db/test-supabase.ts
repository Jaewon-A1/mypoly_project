// 로컬 Supabase 검증. 시험 전용 스택을 만들어 쓰고 지운다. 개발 DB는 건드리지 않는다.
import { withTestStack } from "./test-stack.ts";

await withTestStack(["npx vitest run pglite.test supabase.test --no-file-parallelism --testTimeout=60000 --hookTimeout=60000"]);
