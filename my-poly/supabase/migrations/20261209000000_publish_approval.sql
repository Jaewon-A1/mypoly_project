-- KI-58: 쓰기 역할이 게시 상태를 직접 바꾸거나 공개 중인 정책을 고쳐 승인 없이 공개할 수 있었다.
-- 공개 데이터에 닿는 직접 쓰기를 막고, 공개 내용을 만드는 길을 "초안 → 검수 → 게시 승인(apply_draft)" 하나로 만든다.
-- 내리는 동작(보류·중단)은 항상 허용하고 기록한다. 매칭·L4 기준과 KI-52 장치는 바꾸지 않는다.

begin;

alter table mypoly.policies drop constraint policies_publish_state_check;
alter table mypoly.policies add constraint policies_publish_state_check check (publish_state in ('published', 'held', 'withdrawn'));

-- 초안: 공개본과 분리한 수정안. content는 저장 행 형태({policy, categories, conditions, evidence})이며
-- 보내기 전에 서버가 표준 스키마로 검증한다. 원문을 담으므로 정책을 지우면 함께 지워진다.
create table mypoly.policy_drafts (
  id bigint generated always as identity primary key,
  policy_id text not null references mypoly.policies (id) on delete cascade,
  base_revision bigint not null,
  draft_version integer not null default 1,
  content jsonb not null,
  state text not null default 'draft' check (state in ('draft', 'submitted', 'reviewed', 'approved', 'discarded')),
  edited_by text not null,
  reviewed_version integer,
  reviewed_by text,
  reviewed_at timestamptz,
  approved_by text,
  approved_at timestamptz,
  constraint reviewed_fields check (state not in ('reviewed', 'approved')
    or (reviewed_version = draft_version and reviewed_by is not null and reviewed_at is not null)),
  constraint approved_fields check (state <> 'approved' or (approved_by is not null and approved_at is not null))
);
create unique index policy_one_open_draft on mypoly.policy_drafts (policy_id) where state in ('draft', 'submitted', 'reviewed');

-- 게시 상태 변경 기록. 정책을 지워도 남고, 사유 글만 지운다.
create table mypoly.publish_events (
  id bigint generated always as identity primary key,
  policy_id text not null,
  from_state text not null,
  to_state text not null,
  actor_role text,
  login text not null,
  reason text,
  draft_id bigint,
  changed_at timestamptz not null default now()
);

-- 새 정책에도 바로 개정 번호가 있어야 초안을 만들 수 있다.
create function mypoly.start_revision() returns trigger language plpgsql security definer set search_path = mypoly, pg_temp as $$
begin
  insert into mypoly.policy_revisions (policy_id) values (new.id) on conflict (policy_id) do nothing;
  return null;
end $$;
revoke all on function mypoly.start_revision() from public;
create trigger policies_revision_start after insert on mypoly.policies for each row execute function mypoly.start_revision();
insert into mypoly.policy_revisions (policy_id) select id from mypoly.policies on conflict (policy_id) do nothing;

-- ---- 공개 데이터 직접 쓰기 차단 -------------------------------------------------

-- 스키마 소유자(Migration·삭제 실행·승인 함수 안)만 통과한다. 소유자 계정은 검수 작업에 쓰지 않는다.
create function mypoly.is_owner() returns boolean language sql stable as $$
  select pg_has_role(current_user, (select relowner from pg_class where oid = 'mypoly.policies'::regclass), 'usage')
$$;

create function mypoly.guard_publication() returns trigger language plpgsql set search_path = mypoly, pg_temp as $$
begin
  if mypoly.is_owner() then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.publish_state <> 'held' then raise exception 'publishing requires approval' using errcode = 'MP403'; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.publish_state <> 'held' then raise exception 'published policy cannot be changed directly' using errcode = 'MP403'; end if;
    return old;
  end if;
  -- 내리는 변경만: 상태 외에는 그대로여야 한다.
  if new.publish_state is distinct from old.publish_state then
    if new.publish_state = 'published' or (old.publish_state = 'withdrawn') then
      raise exception 'publishing requires approval' using errcode = 'MP403';
    end if;
    if (to_jsonb(new) - 'publish_state' - 'updated_at') <> (to_jsonb(old) - 'publish_state' - 'updated_at') then
      raise exception 'published policy cannot be changed directly' using errcode = 'MP403';
    end if;
  elsif old.publish_state <> 'held' then
    raise exception 'published policy cannot be changed directly' using errcode = 'MP403';
  end if;
  return new;
end $$;
create trigger policies_guard before insert or update or delete on mypoly.policies
  for each row execute function mypoly.guard_publication();

-- 공개(또는 중단)된 정책의 조건·근거·분야·지역도 직접 바꿀 수 없다.
create function mypoly.guard_children() returns trigger language plpgsql set search_path = mypoly, pg_temp as $$
begin
  if not mypoly.is_owner() and exists (
    select 1 from mypoly.policies p
    where p.publish_state <> 'held'
      and p.id in (case when tg_op <> 'INSERT' then old.policy_id end, case when tg_op <> 'DELETE' then new.policy_id end)
  ) then
    raise exception 'published policy cannot be changed directly' using errcode = 'MP403';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger conditions_guard before insert or update or delete on mypoly.policy_conditions
  for each row execute function mypoly.guard_children();
create trigger evidence_guard before insert or update or delete on mypoly.condition_evidence
  for each row execute function mypoly.guard_children();
create trigger categories_guard before insert or update or delete on mypoly.policy_categories
  for each row execute function mypoly.guard_children();
create trigger regions_guard before insert or update or delete on mypoly.policy_regions
  for each row execute function mypoly.guard_children();

-- 권한을 잃은 뒤에도 보류뿐 아니라 중단도 할 수 있어야 한다.
create or replace function mypoly.require_store_and_process() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.publish_state in ('held', 'withdrawn')
     and (to_jsonb(new) - 'publish_state' - 'updated_at') = (to_jsonb(old) - 'publish_state' - 'updated_at') then
    return new;
  end if;
  if not (mypoly.can(new.source_id, 'collect') and mypoly.can(new.source_id, 'store') and mypoly.can(new.source_id, 'process')) then
    raise exception 'collect, store and process permissions are not allowed for source %', new.source_id;
  end if;
  return new;
end $$;

create function mypoly.log_publish() returns trigger language plpgsql security definer set search_path = mypoly, pg_temp as $$
begin
  if new.publish_state is distinct from old.publish_state then
    insert into mypoly.publish_events (policy_id, from_state, to_state, actor_role, login, reason, draft_id)
    values (new.id, old.publish_state, new.publish_state, nullif(current_setting('mypoly.actor', true), ''), session_user,
            nullif(current_setting('mypoly.reason', true), ''), nullif(current_setting('mypoly.draft', true), '')::bigint);
  end if;
  return null;
end $$;
create trigger policies_publish_log after update on mypoly.policies for each row execute function mypoly.log_publish();

create function mypoly.forget_publish_reason() returns trigger language plpgsql security definer set search_path = mypoly, pg_temp as $$
begin
  update mypoly.publish_events set reason = null where policy_id = old.id;
  return null;
end $$;
create trigger policies_forget_reason after delete on mypoly.policies for each row execute function mypoly.forget_publish_reason();

-- ---- 초안과 승인 함수 -----------------------------------------------------------
-- 초안 테이블에는 아무 역할도 직접 쓰지 않는다. 오류 코드: MP403 금지, MP409 낡은 번호, MP422 상태·내용 불가.

create function mypoly.create_draft(p_policy text, p_revision bigint, p_content jsonb, p_actor text) returns bigint
  language plpgsql security definer set search_path = mypoly, pg_temp as $$
declare current_revision bigint := mypoly.lock_policy(p_policy); draft bigint;
begin
  if current_revision is null then raise exception 'policy does not exist' using errcode = 'MP422'; end if;
  if current_revision <> p_revision then raise exception 'policy changed' using errcode = 'MP409'; end if;
  insert into mypoly.policy_drafts (policy_id, base_revision, content, edited_by)
  values (p_policy, p_revision, p_content, p_actor) returning id into draft;
  return draft;
end $$;

/** 읽은 버전이 그대로이고 아직 끝나지 않은 초안만 잠가 돌려준다. */
create function mypoly.open_draft(p_draft bigint, p_version integer) returns mypoly.policy_drafts
  language plpgsql set search_path = mypoly, pg_temp as $$
declare d mypoly.policy_drafts;
begin
  select * into d from mypoly.policy_drafts where id = p_draft for update;
  if not found or d.state not in ('draft', 'submitted', 'reviewed') then raise exception 'draft is not open' using errcode = 'MP422'; end if;
  if d.draft_version <> p_version then raise exception 'draft changed' using errcode = 'MP409'; end if;
  return d;
end $$;

-- 저장하면 버전이 오르고 검수 결과는 사라진다.
create function mypoly.save_draft(p_draft bigint, p_version integer, p_content jsonb, p_actor text) returns integer
  language plpgsql security definer set search_path = mypoly, pg_temp as $$
begin
  perform mypoly.open_draft(p_draft, p_version);
  update mypoly.policy_drafts set content = p_content, draft_version = draft_version + 1, state = 'draft', edited_by = p_actor,
    reviewed_version = null, reviewed_by = null, reviewed_at = null where id = p_draft;
  return p_version + 1;
end $$;

create function mypoly.submit_draft(p_draft bigint, p_version integer) returns void
  language plpgsql security definer set search_path = mypoly, pg_temp as $$
declare d mypoly.policy_drafts := mypoly.open_draft(p_draft, p_version);
begin
  if d.state <> 'draft' then raise exception 'draft cannot be submitted' using errcode = 'MP422'; end if;
  update mypoly.policy_drafts set state = 'submitted' where id = p_draft;
end $$;

-- 검수 결과: 완료 또는 반려. 완료는 게시가 아니다.
create function mypoly.review_draft(p_draft bigint, p_version integer, p_approve boolean, p_actor text) returns void
  language plpgsql security definer set search_path = mypoly, pg_temp as $$
declare d mypoly.policy_drafts := mypoly.open_draft(p_draft, p_version);
begin
  if d.state <> 'submitted' then raise exception 'draft is not waiting for review' using errcode = 'MP422'; end if;
  if p_approve then
    update mypoly.policy_drafts set state = 'reviewed', reviewed_version = draft_version, reviewed_by = p_actor, reviewed_at = now() where id = p_draft;
  else
    update mypoly.policy_drafts set state = 'draft' where id = p_draft;
  end if;
end $$;

-- 게시 승인: 검수한 버전 = 게시할 버전, 공개본이 초안을 만들 때 그대로, 네 권한이 모두 있을 때만 공개본을 바꾼다.
create function mypoly.apply_draft(p_draft bigint, p_version integer, p_revision bigint, p_actor text) returns bigint
  language plpgsql security definer set search_path = mypoly, pg_temp as $$
declare
  d mypoly.policy_drafts;
  target text;
  src text;
  permission text;
begin
  select policy_id into target from mypoly.policy_drafts where id = p_draft;
  -- 정책을 먼저 잠근다 (KI-52의 잠금 순서).
  if mypoly.lock_policy(target) is distinct from p_revision then raise exception 'policy changed' using errcode = 'MP409'; end if;
  d := mypoly.open_draft(p_draft, p_version);
  if d.state <> 'reviewed' then raise exception 'draft is not reviewed' using errcode = 'MP422'; end if;
  if d.base_revision <> p_revision then raise exception 'draft is based on an older policy' using errcode = 'MP409'; end if;

  select source_id into src from mypoly.policies where id = target;
  foreach permission in array array['collect', 'store', 'process', 'publish'] loop
    if not mypoly.can(src, permission) then raise exception '% permission is not allowed for source %', permission, src using errcode = 'MP403'; end if;
  end loop;
  -- 초안이 다른 정책·출처의 행을 담고 있으면 거절한다.
  if (d.content -> 'policy' ->> 'id') is distinct from target
     or (d.content -> 'policy' ->> 'source_id') is distinct from src
     or exists (
       select 1 from jsonb_array_elements((d.content -> 'categories') || (d.content -> 'conditions') || (d.content -> 'evidence')) e
       where (e ->> 'policy_id') is distinct from target) then
    raise exception 'draft content does not belong to the policy' using errcode = 'MP422';
  end if;

  perform set_config('mypoly.actor', p_actor, true), set_config('mypoly.draft', p_draft::text, true), set_config('mypoly.reason', '', true);
  delete from mypoly.policy_conditions where policy_id = target;
  delete from mypoly.policy_categories where policy_id = target;
  -- 지역 요약은 초안에 없다. 낡은 값을 남기지 않는다 (행이 없다고 전국을 뜻하지 않는다).
  delete from mypoly.policy_regions where policy_id = target;
  update mypoly.policies as t set (
    type, title, summary, benefit_text, situation_tags, goal_tags, audience, delivery, open_to_other_regions_from, region_signal,
    apply_period_type, apply_start, apply_end, apply_end_time, apply_period_text, apply_first_come, apply_budget_limited,
    apply_extension_mentioned, apply_multiple_rounds, apply_extended_end, apply_method, documents, operator_name, contact,
    source_url, apply_url, program_year, round, collected_at, verified_at, anomaly, eligibility_completeness, preferences,
    review_status, reviewed_at, reviewer_role_id, review_reason, publish_state
  ) = (
    select r.type, r.title, r.summary, r.benefit_text, r.situation_tags, r.goal_tags, r.audience, r.delivery, r.open_to_other_regions_from, r.region_signal,
      r.apply_period_type, r.apply_start, r.apply_end, r.apply_end_time, r.apply_period_text, r.apply_first_come, r.apply_budget_limited,
      r.apply_extension_mentioned, r.apply_multiple_rounds, r.apply_extended_end, r.apply_method, r.documents, r.operator_name, r.contact,
      r.source_url, r.apply_url, r.program_year, r.round, r.collected_at, r.verified_at, r.anomaly, r.eligibility_completeness, r.preferences,
      r.review_status, r.reviewed_at, r.reviewer_role_id, r.review_reason, 'published'
    from jsonb_populate_record(t, d.content -> 'policy') r
  ) where t.id = target;
  insert into mypoly.policy_categories select * from jsonb_populate_recordset(null::mypoly.policy_categories, d.content -> 'categories');
  insert into mypoly.policy_conditions select * from jsonb_populate_recordset(null::mypoly.policy_conditions, d.content -> 'conditions');
  insert into mypoly.condition_evidence select * from jsonb_populate_recordset(null::mypoly.condition_evidence, d.content -> 'evidence');

  update mypoly.policy_drafts set state = 'approved', approved_by = p_actor, approved_at = now() where id = p_draft;
  return mypoly.lock_policy(target);
end $$;

-- 공개 보류·중단: 번호와 초안을 확인하지 않는다. 닫는 동작은 항상 되어야 한다.
create function mypoly.stop_publication(p_policy text, p_state text, p_reason text, p_actor text) returns void
  language plpgsql security definer set search_path = mypoly, pg_temp as $$
begin
  if p_state not in ('held', 'withdrawn') then raise exception 'state must be held or withdrawn' using errcode = 'MP422'; end if;
  if p_state = 'withdrawn' and coalesce(btrim(p_reason), '') = '' then raise exception 'withdrawal needs a reason' using errcode = 'MP422'; end if;
  perform mypoly.lock_policy(p_policy);
  perform set_config('mypoly.actor', p_actor, true), set_config('mypoly.reason', coalesce(p_reason, ''), true), set_config('mypoly.draft', '', true);
  -- 중단한 정책을 보류로 되돌려 승인 요건을 낮추지 않는다.
  update mypoly.policies set publish_state = p_state where id = p_policy and not (publish_state = 'withdrawn' and p_state = 'held');
end $$;

-- 삭제 잔존 검사에 초안을 포함한다 (초안은 정책과 함께 연쇄 삭제된다).
create or replace function mypoly.deletion_residue(p_source text, p_scope text, p_ids text[]) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'policies', (select count(*) from mypoly.policies where source_id = p_source or id = any (p_ids)),
    'categories', (select count(*) from mypoly.policy_categories where policy_id = any (p_ids)),
    'regions', (select count(*) from mypoly.policy_regions where policy_id = any (p_ids)),
    'conditions', (select count(*) from mypoly.policy_conditions where policy_id = any (p_ids)),
    'evidence', (select count(*) from mypoly.condition_evidence where policy_id = any (p_ids) or source_id = p_source),
    'drafts', (select count(*) from mypoly.policy_drafts where policy_id = any (p_ids)),
    'publish_reasons', (select count(*) from mypoly.publish_events where policy_id = any (p_ids) and reason is not null),
    'duplicates', (select count(*) from mypoly.duplicate_candidates where policy_a = any (p_ids) or policy_b = any (p_ids)),
    'change_log', (select count(*) from mypoly.policy_change_log where policy_id = any (p_ids)),
    'review_text', (select count(*) from mypoly.policy_reviews
                    where policy_id = any (p_ids) and (note is not null or source_url is not null or source_hash is not null)),
    'raw_records', case when p_scope = 'all' then (select count(*) from mypoly.policy_source_records where source_id = p_source) else 0 end,
    'organizations', case when p_scope = 'all' then (select count(*) from mypoly.organizations where source_id = p_source) else 0 end,
    'region_map', case when p_scope = 'all' then (select count(*) from mypoly.source_region_map where source_id = p_source) else 0 end
  )
$$;

-- ---- 접근 권한 ------------------------------------------------------------------
-- 편집·검수·게시를 나눈다. 모두 로그인할 수 없는 역할이며 공개 테이블에 직접 쓰지 못한다.

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'mypoly_editor') then create role mypoly_editor nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'mypoly_reviewer') then create role mypoly_reviewer nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'mypoly_publisher') then create role mypoly_publisher nologin; end if;
end $$;

revoke all on function mypoly.is_owner(), mypoly.guard_publication(), mypoly.guard_children(), mypoly.log_publish(),
  mypoly.forget_publish_reason(), mypoly.open_draft(bigint, integer), mypoly.create_draft(text, bigint, jsonb, text),
  mypoly.save_draft(bigint, integer, jsonb, text), mypoly.submit_draft(bigint, integer), mypoly.review_draft(bigint, integer, boolean, text),
  mypoly.apply_draft(bigint, integer, bigint, text), mypoly.stop_publication(text, text, text, text) from public;
-- 트리거 안에서 호출하는 쪽의 권한으로 실행된다.
grant execute on function mypoly.is_owner() to mypoly_ingest, mypoly_editor, mypoly_reviewer, mypoly_publisher;

grant usage on schema mypoly to mypoly_editor, mypoly_reviewer, mypoly_publisher;
grant execute on function mypoly.create_draft(text, bigint, jsonb, text), mypoly.save_draft(bigint, integer, jsonb, text),
  mypoly.submit_draft(bigint, integer) to mypoly_editor;
grant execute on function mypoly.review_draft(bigint, integer, boolean, text) to mypoly_reviewer;
grant execute on function mypoly.apply_draft(bigint, integer, bigint, text), mypoly.stop_publication(text, text, text, text) to mypoly_publisher;

alter table mypoly.policy_drafts enable row level security;
alter table mypoly.publish_events enable row level security;
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'mypoly' loop
    execute format('grant select on mypoly.%I to mypoly_editor, mypoly_reviewer, mypoly_publisher', t);
    execute format('create policy review_read on mypoly.%I for select to mypoly_editor, mypoly_reviewer, mypoly_publisher using (true)', t);
  end loop;
end $$;
grant execute on function mypoly.can(text, text) to mypoly_editor, mypoly_reviewer, mypoly_publisher;
grant select on mypoly.policy_drafts, mypoly.publish_events to mypoly_ingest;
create policy ingest_read on mypoly.policy_drafts for select to mypoly_ingest using (true);
create policy ingest_read on mypoly.publish_events for select to mypoly_ingest using (true);

commit;
