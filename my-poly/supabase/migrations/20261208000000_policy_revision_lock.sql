-- KI-52: 지연 검사(check_complete, check_evidence, keep_evidence)가 서로 커밋하기 전의 변경을 보지 못해,
-- 겹친 트랜잭션이 규칙을 어긴 상태를 남길 수 있었다. 정책마다 개정 번호 행을 두고, 정책·조건·근거를 바꾸는
-- 트랜잭션이 먼저 그 행을 갱신하게 해 커밋까지 한 줄로 세운다. 기존 검사와 기준은 바꾸지 않는다.

begin;

-- 번호만 담는다. 정책 내용이 없으며 정책을 지우면 함께 지워진다.
create table mypoly.policy_revisions (
  policy_id text primary key references mypoly.policies (id) on delete cascade,
  revision bigint not null default 0
);
insert into mypoly.policy_revisions (policy_id) select id from mypoly.policies;

-- 변경 직전에 개정 번호를 올린다. 같은 정책을 바꾸는 다른 트랜잭션은 커밋까지 기다리고,
-- 더 높은 격리 수준에서는 직렬화 실패(40001)가 난다. 정책이 이미 지워진 연쇄 삭제에서는 아무것도 하지 않는다.
create function mypoly.bump_revision() returns trigger
  language plpgsql security definer set search_path = mypoly, pg_temp as $$
declare
  ids text[];
  column_name text := case when tg_table_name = 'policies' then 'id' else 'policy_id' end;
begin
  -- 조건을 다른 정책으로 옮기면 양쪽 모두. 순서를 정해 교착을 줄인다.
  if tg_op <> 'INSERT' then ids := array[to_jsonb(old) ->> column_name]; end if;
  if tg_op <> 'DELETE' then ids := ids || (to_jsonb(new) ->> column_name); end if;
  insert into mypoly.policy_revisions as r (policy_id, revision)
    select p.id, 1 from mypoly.policies p where p.id = any (ids) order by p.id
    on conflict (policy_id) do update set revision = r.revision + 1;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

create trigger policies_revision before update on mypoly.policies
  for each row execute function mypoly.bump_revision();
create trigger conditions_revision before insert or update or delete on mypoly.policy_conditions
  for each row execute function mypoly.bump_revision();
create trigger evidence_revision before insert or update or delete on mypoly.condition_evidence
  for each row execute function mypoly.bump_revision();

-- 검수 쓰기의 첫 문장: 정책을 잠그고 현재 개정 번호를 돌려준다. 검수자가 읽었던 번호와 다르면 저장하지 않는다.
-- 먼저 잠그면 조건 행과 개정 행을 서로 반대 순서로 잡는 교착도 생기지 않는다.
create function mypoly.lock_policy(p_policy text) returns bigint
  language sql security definer set search_path = mypoly, pg_temp as $$
  insert into mypoly.policy_revisions as r (policy_id)
    select id from mypoly.policies where id = p_policy
    on conflict (policy_id) do update set revision = r.revision
    returning revision
$$;

revoke all on function mypoly.bump_revision(), mypoly.lock_policy(text) from public;
grant execute on function mypoly.lock_policy(text) to mypoly_ingest;
-- 번호는 트리거와 함수만 쓴다.
grant select on mypoly.policy_revisions to mypoly_ingest;
alter table mypoly.policy_revisions enable row level security;
create policy ingest_read on mypoly.policy_revisions for select to mypoly_ingest using (true);

commit;
