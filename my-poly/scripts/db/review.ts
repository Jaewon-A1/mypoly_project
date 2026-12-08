// 검수 앱의 로컬 DB 계정과 가상 시연 데이터. 소유자 접속은 여기(준비 작업)에서만 쓴다.
import { createHash, randomBytes } from "node:crypto";
import pg from "pg";
import { ADMIN_URL, scramVerifier } from "./local.ts";

export const REVIEW_LOGIN = "mypoly_review_app";

async function owner<T>(url: string, work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 3000 });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

/** 스스로는 권한이 없는 로그인 계정. 트랜잭션에서 편집·검수·게시 역할로만 바꿀 수 있다. 비밀번호는 저장하지 않는다. */
export async function reviewerUrl(adminUrl = ADMIN_URL): Promise<string> {
  const password = randomBytes(24).toString("hex");
  await owner(adminUrl, async (admin) => {
    const { rowCount } = await admin.query("select 1 from pg_roles where rolname = $1", [REVIEW_LOGIN]);
    await admin.query(`${rowCount ? "alter" : "create"} role ${REVIEW_LOGIN} login noinherit password '${scramVerifier(password)}'`);
    await admin.query(`grant mypoly_editor, mypoly_reviewer, mypoly_publisher to ${REVIEW_LOGIN} with inherit false, set true`);
  });
  const target = new URL(adminUrl);
  [target.username, target.password] = [REVIEW_LOGIN, password];
  return target.href;
}

/** 가상 원문과, 아직 한 번도 공개하지 않은 가상 정책 두 건. 여러 번 실행해도 같다. */
export async function loadReviewDemo(adminUrl = ADMIN_URL): Promise<void> {
  await owner(adminUrl, async (db) => {
    await db.query("begin");
    for (const [id, title] of [["DEMO1", "[가상] 청년 면접 준비 지원 (게시 전)"], ["DEMO2", "[가상] 첫 직장 적응 교육 (게시 전)"]]) {
      const added = await db.query(`insert into mypoly.policies (id, source_id, external_id, data_origin, title, summary, apply_period_type, source_url, collected_at, verified_at)
        values ($1, 'MOCK-A', $1, 'mock', $2, '[가상] 시연용 정책이에요.', 'always', 'https://example.invalid/demo', current_date, current_date) on conflict do nothing`, [id, title]);
      if (!added.rowCount) continue;
      await db.query("insert into mypoly.policy_categories (policy_id, category_code, is_primary) values ($1, 'jobs', true)", [id]);
      await db.query(`insert into mypoly.policy_conditions (policy_id, node_id, position, role, node_type, condition_id, kind, constraint_state, value, original_text, structured_by, verification_level)
        values ($1, 'r0', 0, 'required', 'condition', $1 || '-age', 'age', 'specified', '{"min": 19, "max": 34, "basis": "full_age"}', '[가상] 만 19세 이상 34세 이하', 'rule', 1),
               ($1, 'r1', 1, 'required', 'condition', $1 || '-job', 'employment', 'text_only', null, '[가상] 구직 활동 중인 분 (자세한 기준은 공고 참조)', 'rule', 1)`, [id]);
      await db.query("insert into mypoly.condition_evidence (policy_id, node_id, position, source_id, source_field, quote, source_hash) values ($1, 'r0', 0, 'MOCK-A', '지원 대상', '만 19세 이상 34세 이하', 'demo')", [id]);
    }
    const { rows } = await db.query(`select p.id, p.source_id, p.external_id, p.title, p.summary, p.benefit_text, p.apply_method,
        (select jsonb_agg(jsonb_build_object('field', e.source_field, 'quote', e.quote) order by e.node_id, e.position) from mypoly.condition_evidence e where e.policy_id = p.id) as evidence,
        (select string_agg(c.original_text, ' / ' order by c.node_id) from mypoly.policy_conditions c where c.policy_id = p.id and c.original_text is not null) as texts
      from mypoly.policies p where mypoly.can(p.source_id, 'collect') and mypoly.can(p.source_id, 'store')`);
    for (const p of rows) {
      const raw: Record<string, string> = { 안내: "[가상] 시연을 위해 만든 원문이에요. 실제 공고가 아니에요.", 사업명: p.title };
      for (const e of (p.evidence ?? []) as { field: string; quote: string }[]) raw[e.field] = [raw[e.field], e.quote].filter(Boolean).join("\n");
      if (p.texts) raw["자격 안내"] = p.texts;
      if (p.summary) raw["사업 개요"] = p.summary;
      if (p.benefit_text) raw["지원 내용"] = p.benefit_text;
      if (p.apply_method) raw["신청 방법"] = p.apply_method;
      await db.query(`insert into mypoly.policy_source_records (source_id, external_id, policy_id, raw, content_hash) values ($1, $2, $3, $4, $5)
        on conflict (source_id, external_id) do nothing`, [p.source_id, p.external_id, p.id, JSON.stringify(raw), createHash("sha256").update(JSON.stringify(raw)).digest("hex")]);
    }
    await db.query("commit");
  });
}
