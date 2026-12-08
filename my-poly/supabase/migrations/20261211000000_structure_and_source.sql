-- 조건 구조 편집의 재평가와 원문 변경 감지 (review-system-spec 2.4, RT-06).
-- 자동 처리는 낮추기·숨기기만 한다. 원문이 바뀌었다고 조건 값을 고치거나 승인하지 않는다.

begin;

-- ---- 1. 조건의 뜻에 상위 묶음(AND/OR)을 포함 -------------------------------------
-- 묶음이 없는 조건의 해시는 이전과 같다. 묶음 종류가 바뀌면 그 아래 조건의 승인은 효력이 없다.
create or replace function mypoly.condition_hash(p_content jsonb, p_node text) returns text language sql immutable as $$
  with recursive nodes as (
    select c ->> 'node_id' as id, c ->> 'parent_node_id' as parent, c ->> 'node_type' as type
    from jsonb_array_elements(p_content -> 'conditions') c
  ), chain as (
    select n.parent, 1 as depth from nodes n where n.id = p_node
    union all
    select n.parent, chain.depth + 1 from nodes n join chain on n.id = chain.parent where chain.depth < 20
  ), groups as (
    select jsonb_agg(n.type order by chain.depth) as types from chain join nodes n on n.id = chain.parent
  )
  select md5((jsonb_build_object(
    'condition', (select jsonb_build_array(c -> 'role', c -> 'node_type', c -> 'parent_node_id', c -> 'kind', c -> 'constraint_state',
                    c -> 'value', c -> 'original_text', c -> 'anomaly')
                  from jsonb_array_elements(p_content -> 'conditions') c where c ->> 'node_id' = p_node),
    'evidence', (select jsonb_agg(jsonb_build_array(e -> 'source_field', e -> 'quote', e -> 'source_hash') order by (e ->> 'position')::int)
                 from jsonb_array_elements(p_content -> 'evidence') e where e ->> 'node_id' = p_node)
  ) || coalesce((select jsonb_build_object('groups', types) from groups where types is not null), '{}'::jsonb))::text)
$$;

/** 조건 트리의 모양: 어떤 조건이 어디에 어떤 묶음으로 있는가 */
create function mypoly.tree_shape(p_content jsonb) returns text language sql immutable as $$
  select md5(coalesce(jsonb_agg(jsonb_build_array(c -> 'node_id', c -> 'parent_node_id', c -> 'node_type', c -> 'role', c -> 'condition_id')
    order by c ->> 'node_id'), '[]')::text)
  from jsonb_array_elements(p_content -> 'conditions') c
$$;

-- 조건을 지우거나 묶음을 바꾸면 자격의 범위가 달라진다. 남은 조건이 모두 L4여도 "전체 확정"은 풀고 다시 확인하게 한다.
create function mypoly.reshape_draft() returns trigger language plpgsql security definer set search_path = mypoly, pg_temp as $$
begin
  if new.state in ('draft', 'submitted') and new.content #>> '{policy,eligibility_completeness}' = 'complete'
     and mypoly.tree_shape(new.content) <> mypoly.tree_shape(mypoly.current_content(new.policy_id)) then
    new.content := jsonb_set(new.content, '{policy,eligibility_completeness}', '"partial"');
  end if;
  return new;
end $$;
create trigger drafts_reshape before insert or update of content on mypoly.policy_drafts
  for each row execute function mypoly.reshape_draft();

-- ---- 2. 원문 버전 ---------------------------------------------------------------

create function mypoly.source_hash(p_policy text) returns text language sql stable security definer set search_path = mypoly, pg_temp as $$
  select string_agg(content_hash, ',' order by source_id, external_id) from mypoly.policy_source_records where policy_id = p_policy
$$;

alter table mypoly.policy_drafts add column base_source_hash text;
update mypoly.policy_drafts set base_source_hash = mypoly.source_hash(policy_id);

-- 초안은 만들 때의 원문 버전을 기억한다. 원문이 바뀐 초안은 검수 완료도 게시도 할 수 없다.
create function mypoly.check_draft_source() returns trigger language plpgsql security definer set search_path = mypoly, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    new.base_source_hash := mypoly.source_hash(new.policy_id);
  elsif new.state in ('reviewed', 'approved') and new.state <> old.state
        and new.base_source_hash is distinct from mypoly.source_hash(new.policy_id) then
    raise exception 'source changed after the draft was made' using errcode = 'MP409';
  end if;
  return new;
end $$;
create trigger drafts_source before insert or update on mypoly.policy_drafts
  for each row execute function mypoly.check_draft_source();

-- 낡은 원문을 보고 한 조건 승인은 받지 않는다.
create function mypoly.check_review_source() returns trigger language plpgsql security definer set search_path = mypoly, pg_temp as $$
begin
  if new.result = 'approved' and exists (
    select 1 from mypoly.policy_drafts d where d.id = new.draft_id and d.base_source_hash is distinct from mypoly.source_hash(d.policy_id)
  ) then
    raise exception 'source changed after the draft was made' using errcode = 'MP409';
  end if;
  return new;
end $$;
create trigger condition_reviews_source before insert on mypoly.draft_condition_reviews
  for each row execute function mypoly.check_review_source();

-- 원문 변경 기록. 원문 자체는 담지 않고, 바뀐 항목 이름과 조치만 남긴다.
create table mypoly.source_changes (
  id bigint generated always as identity primary key,
  policy_id text not null references mypoly.policies (id) on delete cascade,
  changed_fields text[] not null,
  invalid_conditions text[] not null,
  held boolean not null,
  at timestamptz not null default now()
);
create index source_changes_idx on mypoly.source_changes (policy_id, id desc);

-- 원문이 바뀌면 근거를 다시 맞춰 본다.
--  · 근거 문장이 그 항목에서 사라진 조건: L2로 낮춤
--  · 근거가 있는 항목의 글이 바뀐 조건: L3 이하로 낮춤 (문장이 남아 있어도 뜻이 달라졌을 수 있다)
--  · 자격과 무관하다고 아는 항목만 바뀐 것이 아니거나 근거가 사라졌으면 공개를 보류
create function mypoly.on_source_change() returns trigger language plpgsql security definer set search_path = mypoly, pg_temp as $$
declare
  harmless constant text[] := array['안내', '사업명', '사업 개요', '지원 내용', '신청 방법'];
  before jsonb := coalesce(old.raw, '{}');
  after jsonb := coalesce(new.raw, '{}');
  changed text[];
  invalid text[];
  hold boolean;
begin
  if new.policy_id is null or new.content_hash = old.content_hash then return null; end if;
  select coalesce(array_agg(k order by k), '{}') into changed
    from (select jsonb_object_keys(before) as k union select jsonb_object_keys(after)) keys
    where before -> k is distinct from after -> k;

  perform mypoly.lock_policy(new.policy_id);
  select coalesce(array_agg(distinct c.condition_id), '{}') into invalid
    from mypoly.policy_conditions c join mypoly.condition_evidence e on e.policy_id = c.policy_id and e.node_id = c.node_id
    where c.policy_id = new.policy_id and strpos(coalesce(after ->> e.source_field, ''), e.quote) = 0;
  -- 원문이 없어졌으면 모두 확인할 수 없다.
  hold := new.raw is null or cardinality(invalid) > 0 or exists (select 1 from unnest(changed) f where f <> all (harmless));

  perform set_config('mypoly.actor', 'source-monitor', true), set_config('mypoly.reason', '원문 변경', true), set_config('mypoly.draft', '', true);
  if mypoly.can((select source_id from mypoly.policies where id = new.policy_id), 'process') then
    update mypoly.policies set
      eligibility_completeness = case when eligibility_completeness = 'complete' then 'partial' else eligibility_completeness end,
      review_status = case when review_status = 'not_reviewed' then review_status else 'needs_rereview' end,
      publish_state = case when hold and publish_state = 'published' then 'held' else publish_state end
      where id = new.policy_id;
    update mypoly.policy_conditions c set
      verification_level = least(c.verification_level, case when c.condition_id = any (invalid) then 2 else 3 end),
      meaning_confirmed = false
      where c.policy_id = new.policy_id and c.node_type = 'condition' and (c.condition_id = any (invalid) or exists (
        select 1 from mypoly.condition_evidence e where e.policy_id = c.policy_id and e.node_id = c.node_id and e.source_field = any (changed)));
  elsif hold then
    update mypoly.policies set publish_state = 'held' where id = new.policy_id and publish_state = 'published';
  end if;

  insert into mypoly.source_changes (policy_id, changed_fields, invalid_conditions, held) values (new.policy_id, changed, invalid, hold);
  return null;
end $$;
create trigger source_records_changed after update on mypoly.policy_source_records
  for each row execute function mypoly.on_source_change();

revoke all on function mypoly.tree_shape(jsonb), mypoly.reshape_draft(), mypoly.source_hash(text), mypoly.check_draft_source(),
  mypoly.check_review_source(), mypoly.on_source_change() from public;
grant execute on function mypoly.source_hash(text) to mypoly_editor, mypoly_reviewer, mypoly_publisher;

alter table mypoly.source_changes enable row level security;
grant select on mypoly.source_changes to mypoly_editor, mypoly_reviewer, mypoly_publisher, mypoly_ingest;
create policy review_read on mypoly.source_changes for select to mypoly_editor, mypoly_reviewer, mypoly_publisher, mypoly_ingest using (true);

commit;
