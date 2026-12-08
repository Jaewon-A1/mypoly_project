-- AI 구조화 Phase A: 작업 기록과 후보 초안 (phase-a-plan 3.4). 후보는 검수 대기일 뿐이며 L4·complete·게시가 될 수 없다.

begin;

create table mypoly.structuring_jobs (
  id bigint generated always as identity primary key,
  source_id text not null references mypoly.sources (id) on delete cascade,
  external_id text not null,
  source_hash text not null,
  provider text not null,
  model text not null,
  prompt_version text not null,
  schema_version text not null,
  rules_version text not null,
  -- 정책을 지우면(철회 삭제) 원문 조각이 든 보고도 함께 지워진다.
  policy_id text references mypoly.policies (id) on delete cascade,
  status text not null check (status in ('running', 'drafted', 'waiting_review', 'failed')),
  attempts integer not null default 1,
  error_code text,
  draft_id bigint references mypoly.policy_drafts (id) on delete set null,
  report jsonb,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (source_id, external_id, source_hash, provider, model, prompt_version, schema_version, rules_version)
);
create index structuring_jobs_policy_idx on mypoly.structuring_jobs (policy_id, id desc);

alter table mypoly.structuring_jobs enable row level security;
grant select, insert, update on mypoly.structuring_jobs to mypoly_ingest;
create policy ingest_all on mypoly.structuring_jobs for all to mypoly_ingest using (true) with check (true);
grant select on mypoly.structuring_jobs to mypoly_editor, mypoly_reviewer, mypoly_publisher;
create policy review_read on mypoly.structuring_jobs for select to mypoly_editor, mypoly_reviewer, mypoly_publisher using (true);

-- 후보의 L2·L3는 내용과 근거가 그대로인 동안 초안 저장에서도 유지한다. 승인(L4) 규칙은 그대로다.
create or replace function mypoly.normalize_draft(p_draft bigint, p_policy text, p_content jsonb) returns jsonb
  language plpgsql stable set search_path = mypoly, pg_temp as $$
declare
  current jsonb := mypoly.current_content(p_policy);
  previous jsonb := (select content from mypoly.policy_drafts where id = p_draft);
  node jsonb;
  result jsonb := '[]';
  hash text;
  review mypoly.draft_condition_reviews;
  published jsonb;
  candidate jsonb;
  level integer;
  confirmed boolean;
  method text;
begin
  for node in select value from jsonb_array_elements(p_content -> 'conditions') loop
    if node ->> 'node_type' = 'condition' then
      hash := mypoly.condition_hash(p_content, node ->> 'node_id');
      select * into review from mypoly.draft_condition_reviews r
        where r.draft_id = p_draft and r.condition_id = node ->> 'condition_id' order by r.id desc limit 1;
      select c into published from jsonb_array_elements(current -> 'conditions') c
        where c ->> 'condition_id' = node ->> 'condition_id' and mypoly.condition_hash(current, c ->> 'node_id') = hash;
      select c into candidate from jsonb_array_elements(previous -> 'conditions') c
        where c ->> 'condition_id' = node ->> 'condition_id' and c ->> 'structured_by' = 'ai'
          and (c ->> 'verification_level')::int <= 3 and mypoly.condition_hash(previous, c ->> 'node_id') = hash;
      method := node ->> 'structured_by';
      if review.content_hash = hash then
        level := case when review.result = 'approved' then 4 else review.level_after end;
        confirmed := review.result = 'approved';
      elsif published is not null then
        level := (published ->> 'verification_level')::int;
        confirmed := (published ->> 'meaning_confirmed')::boolean;
        method := published ->> 'structured_by';
      elsif candidate is not null then
        level := (candidate ->> 'verification_level')::int;
        confirmed := false;
        method := 'ai';
      else
        level := least(coalesce((node ->> 'verification_level')::int, 2), 2);
        confirmed := false;
        method := 'manual';
      end if;
      node := node || jsonb_build_object('verification_level', level, 'meaning_confirmed', confirmed, 'structured_by', method);
    end if;
    result := result || jsonb_build_array(node);
  end loop;
  p_content := jsonb_set(p_content, '{conditions}', result);
  if p_content #>> '{policy,eligibility_completeness}' = 'complete'
     and exists (select 1 from jsonb_array_elements(result) c where c ->> 'node_type' = 'condition' and (c ->> 'verification_level')::int < 4) then
    p_content := jsonb_set(p_content, '{policy,eligibility_completeness}', '"partial"');
  end if;
  return p_content;
end $$;

-- 수집 역할 전용. 사람이 진행 중인 초안은 덮지 않고, 보낸 값과 관계없이 수준을 3 이하로 낮춘다.
create function mypoly.create_candidate_draft(p_policy text, p_revision bigint, p_content jsonb) returns bigint
  language plpgsql security definer set search_path = mypoly, pg_temp as $$
declare
  current_revision bigint := mypoly.lock_policy(p_policy);
  body jsonb;
  draft bigint;
begin
  if current_revision is null then raise exception 'policy does not exist' using errcode = 'MP422'; end if;
  if current_revision <> p_revision then raise exception 'policy changed' using errcode = 'MP409'; end if;
  if exists (select 1 from mypoly.policy_drafts where policy_id = p_policy and state in ('draft', 'submitted', 'reviewed')) then
    raise exception 'an open draft exists' using errcode = 'MP423';
  end if;
  if (p_content #>> '{policy,id}') is distinct from p_policy
     or (p_content #>> '{policy,source_id}') is distinct from (select source_id from mypoly.policies where id = p_policy) then
    raise exception 'draft content does not belong to the policy' using errcode = 'MP422';
  end if;
  body := jsonb_set(p_content, '{conditions}', coalesce((
    select jsonb_agg(case when c ->> 'node_type' = 'condition' then c || jsonb_build_object(
        'verification_level', least(coalesce((c ->> 'verification_level')::int, 2), 3), 'meaning_confirmed', false, 'structured_by', 'ai')
      else c end order by n) from jsonb_array_elements(p_content -> 'conditions') with ordinality as t(c, n)), '[]'));
  body := jsonb_set(body, '{policy}', (body -> 'policy') || jsonb_build_object(
    'review_status', 'not_reviewed', 'reviewed_at', null, 'reviewer_role_id', null,
    'eligibility_completeness', case when body #>> '{policy,eligibility_completeness}' = 'complete' then 'partial' else body #>> '{policy,eligibility_completeness}' end));
  perform set_config('mypoly.actor', 'structuring', true), set_config('mypoly.note', '', true), set_config('mypoly.event', '', true);
  insert into mypoly.policy_drafts (policy_id, base_revision, content, edited_by) values (p_policy, p_revision, body, 'structuring') returning id into draft;
  update mypoly.policy_drafts set state = 'submitted' where id = draft;
  return draft;
end $$;

revoke all on function mypoly.create_candidate_draft(text, bigint, jsonb) from public;
grant execute on function mypoly.create_candidate_draft(text, bigint, jsonb), mypoly.current_content(text), mypoly.source_hash(text) to mypoly_ingest;

commit;
