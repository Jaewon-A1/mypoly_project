-- 원문 변경은 기본 보류 (phase-a-plan 1절, D-98). 항목 이름 목록으로 유지 여부를 정하던 규칙을 대체한다.
-- 유지: 공백·줄바꿈·NFC 차이뿐이거나, 바뀐 항목이 모두 그 출처에서 검증 등록한 무관 항목일 때.

begin;

-- 의미가 바뀌지 않는 것으로 보는 차이만 없앤다: 유니코드 정규화와 연속 공백·줄바꿈. 공백을 지우지는 않는다.
create function mypoly.squash(p_text text) returns text language sql immutable as $$
  select btrim(regexp_replace(normalize(coalesce(p_text, ''), nfc), E'[ \t\r\n\f\u000b]+', ' ', 'g'))
$$;

-- 사용자 안내와 자격에 영향이 없다고 사람이 근거와 함께 확인한 항목. 기본은 비어 있고 소유자만 바꾼다.
create table mypoly.source_harmless_fields (
  source_id text not null references mypoly.sources (id) on delete cascade,
  field text not null,
  evidence text not null check (btrim(evidence) <> ''),
  verified_on date not null,
  verified_by_role text not null,
  primary key (source_id, field)
);

create or replace function mypoly.on_source_change() returns trigger language plpgsql security definer set search_path = mypoly, pg_temp as $$
declare
  before jsonb := coalesce(old.raw, '{}');
  after jsonb := coalesce(new.raw, '{}');
  changed text[];
  invalid text[];
  verified boolean;
  hold boolean;
begin
  if new.policy_id is null or new.content_hash = old.content_hash then return null; end if;
  -- 항목이 생기거나 없어졌거나, 정리한 글이 다른 항목
  select coalesce(array_agg(k order by k), '{}') into changed
    from (select jsonb_object_keys(before) as k union select jsonb_object_keys(after)) keys
    where (before ? k) <> (after ? k) or mypoly.squash(before ->> k) <> mypoly.squash(after ->> k);

  perform mypoly.lock_policy(new.policy_id);
  select coalesce(array_agg(distinct c.condition_id), '{}') into invalid
    from mypoly.policy_conditions c join mypoly.condition_evidence e on e.policy_id = c.policy_id and e.node_id = c.node_id
    where c.policy_id = new.policy_id and strpos(mypoly.squash(after ->> e.source_field), mypoly.squash(e.quote)) = 0;

  -- 의미 없는 차이뿐이면 기록만 한다. 초안은 원문 해시가 달라 낡은 것으로 본다.
  if new.raw is not null and cardinality(changed) = 0 and cardinality(invalid) = 0 then
    insert into mypoly.source_changes (policy_id, changed_fields, invalid_conditions, held) values (new.policy_id, '{}', '{}', false);
    return null;
  end if;

  verified := new.raw is not null and not exists (
    select 1 from unnest(changed) f where not exists (
      select 1 from mypoly.source_harmless_fields h where h.source_id = new.source_id and h.field = f));
  hold := not verified or cardinality(invalid) > 0;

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

revoke all on function mypoly.squash(text) from public;
alter table mypoly.source_harmless_fields enable row level security;
grant select on mypoly.source_harmless_fields to mypoly_editor, mypoly_reviewer, mypoly_publisher, mypoly_ingest;
create policy review_read on mypoly.source_harmless_fields for select to mypoly_editor, mypoly_reviewer, mypoly_publisher, mypoly_ingest using (true);

commit;
