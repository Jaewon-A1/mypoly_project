-- 조건별 검수 기록, 초안 이력, 검증 수준 강제 (review-system-spec 2.3, 7절 1-1·4).
-- 편집자가 초안에 L4를 써 넣을 수 없다. L4는 "같은 내용·근거"에 대한 승인 기록이나 현재 공개본에서만 온다.

begin;

create table mypoly.draft_condition_reviews (
  id bigint generated always as identity primary key,
  draft_id bigint not null references mypoly.policy_drafts (id) on delete cascade,
  draft_version integer not null,
  base_revision bigint not null,
  condition_id text not null,
  content_hash text not null,
  result text not null check (result in ('approved', 'needs_check', 'no_evidence', 'rejected')),
  source_confirmed boolean not null,
  reason text,
  level_before smallint not null,
  level_after smallint not null,
  reviewer_role text not null,
  login text not null default session_user,
  reviewed_at timestamptz not null default now(),
  constraint approval_needs_source check (result <> 'approved' or source_confirmed),
  constraint refusal_needs_reason check (result = 'approved' or coalesce(btrim(reason), '') <> '')
);
create index draft_condition_reviews_idx on mypoly.draft_condition_reviews (draft_id, condition_id, id desc);

create table mypoly.draft_events (
  id bigint generated always as identity primary key,
  draft_id bigint not null references mypoly.policy_drafts (id) on delete cascade,
  policy_id text not null,
  event text not null check (event in ('created', 'saved', 'condition_reviewed', 'submitted', 'reviewed', 'returned', 'approved', 'discarded')),
  draft_version integer not null,
  policy_revision bigint,
  actor_role text,
  login text not null default session_user,
  note text,
  -- 저장·조건 검수 직전의 초안 내용. 초안과 함께 지워진다.
  previous jsonb,
  at timestamptz not null default now()
);
create index draft_events_idx on mypoly.draft_events (policy_id, id desc);

create function mypoly.log_draft() returns trigger language plpgsql security definer set search_path = mypoly, pg_temp as $$
declare kind text;
begin
  if tg_op = 'INSERT' then kind := 'created';
  elsif new.draft_version <> old.draft_version then kind := coalesce(nullif(current_setting('mypoly.event', true), ''), 'saved');
  elsif new.state <> old.state then
    kind := case new.state when 'draft' then 'returned' else new.state end;
  else return null;
  end if;
  insert into mypoly.draft_events (draft_id, policy_id, event, draft_version, policy_revision, actor_role, note, previous)
  values (new.id, new.policy_id, kind, new.draft_version,
    (select revision from mypoly.policy_revisions where policy_id = new.policy_id),
    nullif(current_setting('mypoly.actor', true), ''), nullif(current_setting('mypoly.note', true), ''),
    case when tg_op = 'UPDATE' and new.content is distinct from old.content then old.content end);
  return null;
end $$;
create trigger drafts_log after insert or update on mypoly.policy_drafts for each row execute function mypoly.log_draft();

-- 조건 하나의 뜻을 정하는 것(구조·값·원문·이상 상태·근거)의 해시. 검증 수준은 넣지 않는다.
create function mypoly.condition_hash(p_content jsonb, p_node text) returns text language sql immutable as $$
  select md5(jsonb_build_object(
    'condition', (select jsonb_build_array(c -> 'role', c -> 'node_type', c -> 'parent_node_id', c -> 'kind', c -> 'constraint_state',
                    c -> 'value', c -> 'original_text', c -> 'anomaly')
                  from jsonb_array_elements(p_content -> 'conditions') c where c ->> 'node_id' = p_node),
    'evidence', (select jsonb_agg(jsonb_build_array(e -> 'source_field', e -> 'quote', e -> 'source_hash') order by (e ->> 'position')::int)
                 from jsonb_array_elements(p_content -> 'evidence') e where e ->> 'node_id' = p_node)
  )::text)
$$;

-- 지금 공개 테이블의 내용을 초안 형태로 읽는다.
create function mypoly.current_content(p_policy text) returns jsonb language sql stable security definer set search_path = mypoly, pg_temp as $$
  select jsonb_build_object(
    'policy', (select to_jsonb(p) from mypoly.policies p where p.id = p_policy),
    'categories', coalesce((select jsonb_agg(to_jsonb(c) order by c.position) from mypoly.policy_categories c where c.policy_id = p_policy), '[]'),
    'conditions', coalesce((select jsonb_agg(to_jsonb(c) order by c.node_id) from mypoly.policy_conditions c where c.policy_id = p_policy), '[]'),
    'evidence', coalesce((select jsonb_agg(to_jsonb(e) order by e.node_id, e.position) from mypoly.condition_evidence e where e.policy_id = p_policy), '[]'))
$$;

-- 초안의 검증 수준을 승인 기록과 공개본에 맞춘다. 올려 쓴 값은 버린다.
create function mypoly.normalize_draft(p_draft bigint, p_policy text, p_content jsonb) returns jsonb
  language plpgsql stable set search_path = mypoly, pg_temp as $$
declare
  current jsonb := mypoly.current_content(p_policy);
  node jsonb;
  result jsonb := '[]';
  hash text;
  review mypoly.draft_condition_reviews;
  published jsonb;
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
      method := node ->> 'structured_by';
      if review.content_hash = hash then
        level := case when review.result = 'approved' then 4 else review.level_after end;
        confirmed := review.result = 'approved';
      elsif published is not null then
        level := (published ->> 'verification_level')::int;
        confirmed := (published ->> 'meaning_confirmed')::boolean;
        method := published ->> 'structured_by';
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

/** 내용이 바뀌면 전체 검수 표시를 지운다. */
create function mypoly.unreviewed(p_content jsonb) returns jsonb language sql immutable as $$
  select jsonb_set(p_content, '{policy}', (p_content -> 'policy')
    || '{"review_status": "in_review", "reviewed_at": null, "reviewer_role_id": null}'::jsonb)
$$;

create or replace function mypoly.create_draft(p_policy text, p_revision bigint, p_content jsonb, p_actor text) returns bigint
  language plpgsql security definer set search_path = mypoly, pg_temp as $$
declare current_revision bigint := mypoly.lock_policy(p_policy); draft bigint;
begin
  if current_revision is null then raise exception 'policy does not exist' using errcode = 'MP422'; end if;
  if current_revision <> p_revision then raise exception 'policy changed' using errcode = 'MP409'; end if;
  perform set_config('mypoly.actor', p_actor, true), set_config('mypoly.note', '', true), set_config('mypoly.event', '', true);
  insert into mypoly.policy_drafts (policy_id, base_revision, content, edited_by)
  values (p_policy, p_revision, mypoly.unreviewed(mypoly.normalize_draft(null, p_policy, p_content)), p_actor) returning id into draft;
  return draft;
end $$;

create or replace function mypoly.save_draft(p_draft bigint, p_version integer, p_content jsonb, p_actor text) returns integer
  language plpgsql security definer set search_path = mypoly, pg_temp as $$
declare d mypoly.policy_drafts := mypoly.open_draft(p_draft, p_version);
begin
  perform set_config('mypoly.actor', p_actor, true), set_config('mypoly.note', '', true), set_config('mypoly.event', 'saved', true);
  update mypoly.policy_drafts set content = mypoly.unreviewed(mypoly.normalize_draft(p_draft, d.policy_id, p_content)),
    draft_version = draft_version + 1, state = 'draft', edited_by = p_actor,
    reviewed_version = null, reviewed_by = null, reviewed_at = null where id = p_draft;
  return p_version + 1;
end $$;

-- 조건 하나의 검수. 승인(L4)은 원문 대조 확인과 근거가 있어야 한다.
create function mypoly.review_condition(
  p_draft bigint, p_version integer, p_condition text, p_result text, p_source_confirmed boolean, p_reason text, p_actor text
) returns integer language plpgsql security definer set search_path = mypoly, pg_temp as $$
declare
  d mypoly.policy_drafts := mypoly.open_draft(p_draft, p_version);
  node jsonb;
  changed jsonb;
  body jsonb;
  before integer;
  after integer;
begin
  select c into node from jsonb_array_elements(d.content -> 'conditions') c where c ->> 'condition_id' = p_condition;
  if node is null then raise exception 'condition does not exist' using errcode = 'MP422'; end if;
  if p_result = 'approved' and not coalesce(p_source_confirmed, false) then
    raise exception 'approval needs a confirmed comparison with the source' using errcode = 'MP422';
  end if;
  if p_result = 'approved' and not exists (
    select 1 from jsonb_array_elements(d.content -> 'evidence') e where e ->> 'node_id' = node ->> 'node_id' and coalesce(btrim(e ->> 'quote'), '') <> ''
  ) then
    raise exception 'approval needs evidence' using errcode = 'MP422';
  end if;
  before := (node ->> 'verification_level')::int;
  after := case p_result when 'approved' then 4 when 'needs_check' then least(before, 3) else least(before, 2) end;
  changed := node || jsonb_build_object('verification_level', after, 'meaning_confirmed', p_result = 'approved',
    -- 반려한 조건은 이상 상태라 판정에 쓰지 않는다. 승인하면 해제한다.
    'anomaly', case p_result when 'rejected' then 'conflict' when 'approved' then 'none' else node ->> 'anomaly' end);
  body := jsonb_set(d.content, '{conditions}', (
    select jsonb_agg(case when c ->> 'condition_id' = p_condition then changed else c end order by ordinality)
    from jsonb_array_elements(d.content -> 'conditions') with ordinality as t(c, ordinality)));
  if after < 4 and body #>> '{policy,eligibility_completeness}' = 'complete' then
    body := jsonb_set(body, '{policy,eligibility_completeness}', '"partial"');
  end if;

  insert into mypoly.draft_condition_reviews
    (draft_id, draft_version, base_revision, condition_id, content_hash, result, source_confirmed, reason, level_before, level_after, reviewer_role)
  values (p_draft, p_version + 1, d.base_revision, p_condition, mypoly.condition_hash(body, node ->> 'node_id'), p_result,
    coalesce(p_source_confirmed, false), nullif(btrim(p_reason), ''), before, after, p_actor);
  perform set_config('mypoly.actor', p_actor, true), set_config('mypoly.note', '', true), set_config('mypoly.event', 'condition_reviewed', true);
  -- 전체 검수가 끝난 초안이었다면 다시 검수 대기로 돌아간다.
  update mypoly.policy_drafts set content = mypoly.unreviewed(body), draft_version = draft_version + 1,
    state = case when state = 'reviewed' then 'submitted' else state end,
    reviewed_version = null, reviewed_by = null, reviewed_at = null where id = p_draft;
  return p_version + 1;
end $$;

-- 전체 검수: 확인하지 않은(L4 아닌) 조건의 수를 알고 있어야 완료할 수 있다. 완료는 게시가 아니다.
drop function mypoly.review_draft(bigint, integer, boolean, text);
create function mypoly.review_draft(
  p_draft bigint, p_version integer, p_approve boolean, p_unconfirmed integer, p_complete boolean, p_reason text, p_actor text
) returns void language plpgsql security definer set search_path = mypoly, pg_temp as $$
declare
  d mypoly.policy_drafts := mypoly.open_draft(p_draft, p_version);
  unconfirmed integer;
begin
  if d.state <> 'submitted' then raise exception 'draft is not waiting for review' using errcode = 'MP422'; end if;
  perform set_config('mypoly.actor', p_actor, true), set_config('mypoly.note', coalesce(p_reason, ''), true), set_config('mypoly.event', '', true);
  if not p_approve then
    if coalesce(btrim(p_reason), '') = '' then raise exception 'return needs a reason' using errcode = 'MP422'; end if;
    update mypoly.policy_drafts set state = 'draft' where id = p_draft;
    return;
  end if;
  select count(*) into unconfirmed from jsonb_array_elements(d.content -> 'conditions') c
    where c ->> 'node_type' = 'condition' and (c ->> 'verification_level')::int < 4;
  if p_unconfirmed is distinct from unconfirmed then
    raise exception 'the number of unconfirmed conditions does not match' using errcode = 'MP409';
  end if;
  if p_complete and unconfirmed > 0 then raise exception 'complete needs every condition at level 4' using errcode = 'MP422'; end if;
  update mypoly.policy_drafts set state = 'reviewed', reviewed_version = draft_version, reviewed_by = p_actor, reviewed_at = now(),
    content = jsonb_set(content, '{policy}', (content -> 'policy') || jsonb_build_object(
      'review_status', 'done', 'reviewed_at', (now() at time zone 'Asia/Seoul')::date, 'reviewer_role_id', p_actor,
      'eligibility_completeness', case when p_complete then 'complete'
        when content #>> '{policy,eligibility_completeness}' = 'complete' then 'partial'
        else content #>> '{policy,eligibility_completeness}' end))
    where id = p_draft;
end $$;

create function mypoly.discard_draft(p_draft bigint, p_version integer, p_actor text) returns void
  language plpgsql security definer set search_path = mypoly, pg_temp as $$
begin
  perform mypoly.open_draft(p_draft, p_version);
  perform set_config('mypoly.actor', p_actor, true), set_config('mypoly.note', '', true), set_config('mypoly.event', '', true);
  update mypoly.policy_drafts set state = 'discarded' where id = p_draft;
end $$;

-- ---- 권한 ----------------------------------------------------------------------

revoke all on function mypoly.log_draft(), mypoly.condition_hash(jsonb, text), mypoly.current_content(text),
  mypoly.normalize_draft(bigint, text, jsonb), mypoly.unreviewed(jsonb),
  mypoly.review_condition(bigint, integer, text, text, boolean, text, text),
  mypoly.review_draft(bigint, integer, boolean, integer, boolean, text, text), mypoly.discard_draft(bigint, integer, text) from public;
grant execute on function mypoly.review_condition(bigint, integer, text, text, boolean, text, text),
  mypoly.review_draft(bigint, integer, boolean, integer, boolean, text, text) to mypoly_reviewer;
grant execute on function mypoly.discard_draft(bigint, integer, text) to mypoly_editor;
grant execute on function mypoly.current_content(text) to mypoly_editor, mypoly_reviewer, mypoly_publisher;

alter table mypoly.draft_condition_reviews enable row level security;
alter table mypoly.draft_events enable row level security;
-- 기록은 읽기만. 쓰기는 함수와 트리거만 한다.
grant select on mypoly.draft_condition_reviews, mypoly.draft_events to mypoly_editor, mypoly_reviewer, mypoly_publisher, mypoly_ingest;
create policy review_read on mypoly.draft_condition_reviews for select to mypoly_editor, mypoly_reviewer, mypoly_publisher, mypoly_ingest using (true);
create policy review_read on mypoly.draft_events for select to mypoly_editor, mypoly_reviewer, mypoly_publisher, mypoly_ingest using (true);

commit;
