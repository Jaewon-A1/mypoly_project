-- MyPoly 초기 스키마 (specs/database-design.md 8절). 표준 데이터 구조(src/domain/model)를 따른다.
-- 상태: PGlite(PostgreSQL 19, WASM)에서 실행 검증. Supabase(로컬·클라우드)에서는 **실행한 적이 없다.**
-- 사용자 프로필, 서술 원문, 상담 기록, 민감정보, 추천 결과를 담는 테이블은 없다.

begin;

create schema if not exists mypoly;

-- 이 데이터베이스가 가상 데이터용인지 실제 데이터용인지. 한 곳에 섞지 않는다.
create table mypoly.environment (
  singleton boolean primary key default true check (singleton),
  data_kind text not null check (data_kind in ('mock', 'real'))
);

create table mypoly.sources (
  id text primary key,
  name text not null,
  url text check (url is null or url ~ '^https?://'),
  method text not null default 'manual' check (method in ('api', 'file', 'crawl', 'manual')),
  is_mock boolean not null default false,
  enabled boolean not null default false,
  authority smallint not null default 1 check (authority between 1 and 3),
  attribution text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table mypoly.source_permissions (
  source_id text not null references mypoly.sources (id) on delete cascade,
  permission text not null check (permission in ('collect', 'store', 'process', 'ai_transfer', 'publish', 'commercial')),
  status text not null default 'unconfirmed' check (status in ('allowed', 'conflicting', 'unconfirmed', 'forbidden')),
  evidence text,
  checked_at date,
  checked_by_role text,
  conditions text,
  primary key (source_id, permission),
  constraint allowed_needs_evidence check (status <> 'allowed' or (evidence is not null and checked_at is not null))
);

create table mypoly.source_permission_history (
  id bigint generated always as identity primary key,
  -- 출처를 지워도 이력은 남도록 외래키를 두지 않는다.
  source_id text not null,
  permission text not null,
  status text not null,
  evidence text,
  checked_at date,
  changed_at timestamptz not null default now()
);

create table mypoly.categories (
  code text primary key,
  name text not null
);

create table mypoly.regions (
  code text primary key,
  name text not null,
  level text not null check (level in ('sido', 'sigungu', 'district')),
  parent_code text references mypoly.regions (code) deferrable initially deferred,
  valid_from date,
  valid_to date,
  -- 공식 행정구역 코드가 아닌 표본
  is_sample boolean not null default false
);

create table mypoly.region_successions (
  old_code text not null references mypoly.regions (code) on delete cascade,
  new_code text not null references mypoly.regions (code) on delete cascade,
  relation text not null check (relation in ('contains', 'partial')),
  primary key (old_code, new_code)
);

create table mypoly.source_region_map (
  source_id text not null references mypoly.sources (id) on delete cascade,
  source_code text not null,
  region_code text references mypoly.regions (code),
  primary key (source_id, source_code)
);

-- 출처별 정규화 기록 한 건이 한 행이다. 출처 간 병합은 조회할 때 한다.
create table mypoly.policies (
  id text primary key,
  source_id text not null references mypoly.sources (id),
  external_id text not null,
  data_origin text not null check (data_origin in ('mock', 'official', 'manual')),
  type text not null default 'policy' check (type in ('policy', 'program', 'space')),
  title text not null check (title <> ''),
  summary text,
  benefit_text text,
  situation_tags text[] not null default '{}',
  goal_tags text[] not null default '{}',
  audience text not null default 'youth' check (audience in ('youth', 'general')),
  delivery text not null default 'unknown' check (delivery in ('online', 'in_person', 'mixed', 'unknown')),
  open_to_other_regions_from text,
  region_signal text[] not null default '{}',
  apply_period_type text not null check (apply_period_type in ('fixed', 'always', 'closed', 'unknown')),
  apply_start date,
  apply_end date,
  apply_end_time text check (apply_end_time is null or apply_end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  apply_period_text text,
  apply_first_come boolean not null default false,
  apply_budget_limited boolean not null default false,
  apply_extension_mentioned boolean not null default false,
  apply_multiple_rounds boolean not null default false,
  apply_extended_end date,
  apply_method text,
  documents text,
  operator_name text,
  contact text,
  source_url text not null check (source_url ~ '^https?://'),
  apply_url text check (apply_url is null or apply_url ~ '^https?://'),
  program_year smallint,
  round integer,
  collected_at date not null,
  verified_at date not null,
  anomaly text not null default 'none' check (anomaly in ('none', 'conflict', 'stale', 'unavailable')),
  eligibility_completeness text not null default 'unknown' check (eligibility_completeness in ('complete', 'partial', 'unknown')),
  preferences text[] not null default '{}',
  review_status text not null default 'not_reviewed'
    check (review_status in ('not_reviewed', 'in_review', 'done', 'held', 'needs_rereview')),
  reviewed_at date,
  reviewer_role_id text,
  review_reason text,
  publish_state text not null default 'held' check (publish_state in ('published', 'held')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source_id, external_id),
  constraint complete_needs_review check (eligibility_completeness <> 'complete' or review_status = 'done')
);
create index policies_publish_idx on mypoly.policies (publish_state);
create index policies_apply_end_idx on mypoly.policies (apply_end);

create table mypoly.policy_categories (
  policy_id text not null references mypoly.policies (id) on delete cascade,
  category_code text not null references mypoly.categories (code),
  is_primary boolean not null default false,
  position smallint not null default 0,
  primary key (policy_id, category_code)
);
create unique index policy_one_primary_category on mypoly.policy_categories (policy_id) where is_primary;
create index policy_categories_code_idx on mypoly.policy_categories (category_code);

-- 목록 검색용 요약. 자격 판정은 policy_conditions를 쓴다. 행이 없다고 전국을 뜻하지 않는다.
create table mypoly.policy_regions (
  policy_id text not null references mypoly.policies (id) on delete cascade,
  region_code text not null references mypoly.regions (code),
  basis text not null check (basis in ('residence', 'workplace', 'school', 'business')),
  primary key (policy_id, region_code, basis)
);
create index policy_regions_code_idx on mypoly.policy_regions (region_code);

-- 신청 조건 트리 (allOf / anyOf / 조건)
create table mypoly.policy_conditions (
  policy_id text not null references mypoly.policies (id) on delete cascade,
  node_id text not null,
  parent_node_id text,
  position smallint not null,
  role text not null check (role in ('required', 'exclusion')),
  node_type text not null check (node_type in ('all_of', 'any_of', 'condition')),
  condition_id text,
  kind text check (kind in ('age', 'region', 'employment', 'education', 'income', 'asset', 'household', 'housing', 'other')),
  constraint_state text check (constraint_state in ('none', 'specified', 'text_only', 'unknown')),
  value jsonb,
  original_text text,
  structured_by text check (structured_by in ('source', 'rule', 'ai', 'manual')),
  verification_level smallint check (verification_level between 0 and 4),
  meaning_confirmed boolean not null default false,
  assumed boolean not null default false,
  anomaly text not null default 'none' check (anomaly in ('none', 'conflict', 'stale', 'unavailable')),
  primary key (policy_id, node_id),
  foreign key (policy_id, parent_node_id) references mypoly.policy_conditions (policy_id, node_id)
    on delete cascade deferrable initially deferred,
  constraint condition_fields check (
    node_type <> 'condition'
    or (condition_id is not null and kind is not null and constraint_state is not null
        and structured_by is not null and verification_level is not null)
  ),
  constraint specified_needs_value check (constraint_state is distinct from 'specified' or value is not null),
  unique (policy_id, condition_id)
);

create table mypoly.condition_evidence (
  policy_id text not null,
  node_id text not null,
  position smallint not null,
  source_id text not null references mypoly.sources (id),
  source_field text not null,
  quote text not null check (quote <> ''),
  source_hash text not null,
  primary key (policy_id, node_id, position),
  foreign key (policy_id, node_id) references mypoly.policy_conditions (policy_id, node_id) on delete cascade
);

create table mypoly.policy_source_records (
  source_id text not null references mypoly.sources (id),
  external_id text not null,
  policy_id text references mypoly.policies (id) on delete set null,
  raw jsonb,
  content_hash text not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  missing_count smallint not null default 0,
  primary key (source_id, external_id)
);

-- 검수 기록 (검수자는 이름이 아니라 역할 ID)
create table mypoly.policy_reviews (
  id bigint generated always as identity primary key,
  -- 정책을 지워도 검수 기록은 남는다. 새 기록의 정책 존재는 트리거가 확인한다.
  policy_id text not null,
  condition_id text,
  action text not null check (action in ('approve', 'edit', 'reject', 'add', 'complete', 'hold', 'rereview')),
  reviewer_role text not null,
  reviewed_at timestamptz not null default now(),
  source_url text,
  source_hash text,
  minutes integer check (minutes is null or minutes >= 0),
  note text
);
create index policy_reviews_policy_idx on mypoly.policy_reviews (policy_id, reviewed_at desc);

-- 변경 이력: 바뀌기 전의 행
create table mypoly.policy_change_log (
  id bigint generated always as identity primary key,
  policy_id text not null,
  table_name text not null,
  operation text not null check (operation in ('update', 'delete')),
  old_row jsonb not null,
  changed_at timestamptz not null default now()
);
create index policy_change_log_idx on mypoly.policy_change_log (policy_id, changed_at desc);

create table mypoly.sync_logs (
  id bigint generated always as identity primary key,
  source_id text not null references mypoly.sources (id),
  started_at timestamptz not null,
  finished_at timestamptz,
  status text not null check (status in ('success', 'partial', 'failed')),
  fetched integer not null default 0,
  created integer not null default 0,
  updated integer not null default 0,
  held integer not null default 0,
  -- 인증키, 요청 URL, 원본 값을 넣지 않는다.
  error_code text
);
create index sync_logs_source_idx on mypoly.sync_logs (source_id, started_at desc);

create table mypoly.duplicate_candidates (
  policy_a text not null references mypoly.policies (id) on delete cascade,
  policy_b text not null references mypoly.policies (id) on delete cascade,
  reason text not null,
  status text not null default 'open' check (status in ('open', 'merged', 'rejected')),
  primary key (policy_a, policy_b),
  check (policy_a < policy_b)
);

-- 청년센터·상담기관 (공개 기관 정보만. 담당자 개인 정보는 넣지 않는다)
create table mypoly.organizations (
  id text primary key,
  org_type text not null check (org_type in ('youth_center', 'counseling', 'related')),
  source_id text not null references mypoly.sources (id),
  external_id text not null,
  name text not null,
  region_code text references mypoly.regions (code),
  address text,
  phone text,
  url text check (url is null or url ~ '^https?://'),
  verified_at date not null,
  unique (source_id, external_id)
);
create index organizations_region_idx on mypoly.organizations (region_code, org_type);

-- 철회 데이터 삭제 요청과 결과 (감사 기록). 원문이나 정책 내용을 담지 않는다.
create table mypoly.deletion_requests (
  id bigint generated always as identity primary key,
  source_id text not null,
  scope text not null check (scope in ('all', 'derived')),
  -- 'immediate' 즉시 삭제 의무, 'contract' 약관·계약 기한, 'internal' 기한이 없을 때의 내부 목표(최대 30일, 법적 유예가 아니다)
  due_basis text not null check (due_basis in ('immediate', 'contract', 'internal')),
  requested_on date not null default current_date,
  due_on date not null,
  requested_by_role text not null,
  approved_by_role text,
  approved_on date,
  executed_at timestamptz,
  deleted jsonb,
  constraint approval_pair check ((approved_by_role is null) = (approved_on is null)),
  constraint executed_needs_approval check (executed_at is null or approved_on is not null),
  constraint immediate_due check (due_basis <> 'immediate' or due_on = requested_on),
  constraint internal_due check (due_basis <> 'internal' or due_on between requested_on and requested_on + 30)
);

-- ---- 게이트 ---------------------------------------------------------------

-- 데이터가 들어온 뒤에는 환경 종류를 바꾸거나 지울 수 없다.
create function mypoly.lock_environment() returns trigger language plpgsql as $$
begin
  if exists (select 1 from mypoly.sources) then raise exception 'environment cannot change while data exists'; end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger environment_lock before update or delete on mypoly.environment
  for each row execute function mypoly.lock_environment();

create function mypoly.touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger sources_touch before update on mypoly.sources for each row execute function mypoly.touch();

-- 출처의 가상 여부는 환경과 같아야 한다.
create function mypoly.check_source_environment() returns trigger language plpgsql as $$
declare kind text;
begin
  select data_kind into kind from mypoly.environment;
  if kind is null then raise exception 'environment is not set'; end if;
  if new.is_mock <> (kind = 'mock') then raise exception 'mock and real data must not be mixed'; end if;
  return new;
end $$;
create trigger sources_environment before insert or update on mypoly.sources
  for each row execute function mypoly.check_source_environment();

-- 공개 뷰가 이 함수를 부르므로, 읽기 역할에 권한 테이블을 주지 않고도 동작하도록 정의자 권한으로 실행한다.
create function mypoly.can(p_source text, p_permission text) returns boolean
  language sql stable security definer set search_path = mypoly, pg_temp as $$
  select exists (
    select 1 from mypoly.sources s
    join mypoly.source_permissions p on p.source_id = s.id
    where s.id = p_source and s.enabled and p.permission = p_permission and p.status = 'allowed'
  )
$$;

-- 저장 직전: 수집·저장 권한이 없는 출처의 원본·기관 정보는 들어올 수 없다 (V-37).
create function mypoly.require_store() returns trigger language plpgsql as $$
begin
  -- 정책을 삭제할 때 연결만 끊는 변경은 저장 권한이 철회된 뒤에도 허용한다.
  if tg_op = 'UPDATE' and (to_jsonb(new) ->> 'policy_id') is null
     and (to_jsonb(new) - 'policy_id') = (to_jsonb(old) - 'policy_id') then
    return new;
  end if;
  if not (mypoly.can(new.source_id, 'collect') and mypoly.can(new.source_id, 'store')) then
    raise exception 'collect and store permissions are not allowed for source %', new.source_id;
  end if;
  return new;
end $$;
create trigger source_records_store_gate before insert or update on mypoly.policy_source_records
  for each row execute function mypoly.require_store();
create trigger organizations_store_gate before insert or update on mypoly.organizations
  for each row execute function mypoly.require_store();

-- 정규화한 정책은 수집·저장·가공 권한이 모두 필요하다.
-- 권한을 잃은 뒤에도 노출을 멈추는 변경(보류)은 허용한다. 내용은 고칠 수 없다.
create function mypoly.require_store_and_process() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.publish_state = 'held'
     and (to_jsonb(new) - 'publish_state' - 'updated_at') = (to_jsonb(old) - 'publish_state' - 'updated_at') then
    return new;
  end if;
  if not (mypoly.can(new.source_id, 'collect') and mypoly.can(new.source_id, 'store') and mypoly.can(new.source_id, 'process')) then
    raise exception 'collect, store and process permissions are not allowed for source %', new.source_id;
  end if;
  return new;
end $$;
create trigger policies_store_gate before insert or update on mypoly.policies
  for each row execute function mypoly.require_store_and_process();
create trigger policies_touch before update on mypoly.policies for each row execute function mypoly.touch();

create function mypoly.check_review_policy() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from mypoly.policies where id = new.policy_id) then
    raise exception 'policy % does not exist', new.policy_id;
  end if;
  return new;
end $$;
create trigger policy_reviews_policy before insert on mypoly.policy_reviews
  for each row execute function mypoly.check_review_policy();

create function mypoly.check_policy_origin() returns trigger language plpgsql as $$
declare mock boolean;
begin
  select is_mock into mock from mypoly.sources where id = new.source_id;
  if mock <> (new.data_origin = 'mock') then raise exception 'data_origin does not match the source'; end if;
  return new;
end $$;
create trigger policies_origin before insert or update on mypoly.policies
  for each row execute function mypoly.check_policy_origin();

-- 이력은 트리거만 쓸 수 있도록 정의자 권한으로 기록한다. 쓰기 역할에는 이력 INSERT 권한이 없다.
create function mypoly.log_permission() returns trigger
  language plpgsql security definer set search_path = mypoly, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    insert into mypoly.source_permission_history (source_id, permission, status, evidence, checked_at)
    values (old.source_id, old.permission, 'deleted', old.evidence, old.checked_at);
    return old;
  end if;
  insert into mypoly.source_permission_history (source_id, permission, status, evidence, checked_at)
  values (new.source_id, new.permission, new.status, new.evidence, new.checked_at);
  return new;
end $$;
create trigger source_permissions_history after insert or update or delete on mypoly.source_permissions
  for each row execute function mypoly.log_permission();

create function mypoly.log_change() returns trigger
  language plpgsql security definer set search_path = mypoly, pg_temp as $$
declare row_data jsonb := to_jsonb(old);
begin
  insert into mypoly.policy_change_log (policy_id, table_name, operation, old_row)
  values (coalesce(row_data ->> 'policy_id', row_data ->> 'id'), tg_table_name, lower(tg_op), row_data);
  return null;
end $$;
create trigger policies_log after update or delete on mypoly.policies
  for each row execute function mypoly.log_change();
create trigger conditions_log after update or delete on mypoly.policy_conditions
  for each row execute function mypoly.log_change();

-- 완전성 complete는 모든 조건이 L4일 때만 (D-38). 트랜잭션 끝에 검사한다.
create function mypoly.check_complete() returns trigger language plpgsql as $$
declare pid text := coalesce(to_jsonb(new) ->> 'policy_id', to_jsonb(new) ->> 'id');
begin
  if exists (
    select 1 from mypoly.policies p
    join mypoly.policy_conditions c on c.policy_id = p.id
    where p.id = pid and p.eligibility_completeness = 'complete'
      and c.node_type = 'condition' and c.verification_level < 4
  ) then
    raise exception 'complete policy % has a condition below level 4', pid;
  end if;
  return null;
end $$;
create constraint trigger policies_complete after insert or update on mypoly.policies
  deferrable initially deferred for each row execute function mypoly.check_complete();
create constraint trigger conditions_complete after insert or update on mypoly.policy_conditions
  deferrable initially deferred for each row execute function mypoly.check_complete();

-- 근거는 그 정책 기록과 같은 출처의 원문이어야 한다. 다르면 철회·삭제 때 원문이 남는다.
create function mypoly.check_evidence_source() returns trigger language plpgsql as $$
begin
  if new.source_id is distinct from (select source_id from mypoly.policies where id = new.policy_id) then
    raise exception 'evidence source of % does not match the policy source', new.policy_id;
  end if;
  return new;
end $$;
create trigger evidence_source before insert or update on mypoly.condition_evidence
  for each row execute function mypoly.check_evidence_source();

-- 구조화한 조건(specified, none)에는 원문 근거가 있어야 한다 (AC-16-1).
create function mypoly.check_evidence() returns trigger language plpgsql as $$
begin
  if new.constraint_state in ('specified', 'none') and not exists (
    select 1 from mypoly.condition_evidence e where e.policy_id = new.policy_id and e.node_id = new.node_id
  ) then
    raise exception 'condition %/% needs evidence', new.policy_id, new.node_id;
  end if;
  return null;
end $$;
create constraint trigger conditions_evidence after insert or update on mypoly.policy_conditions
  deferrable initially deferred for each row execute function mypoly.check_evidence();

-- 근거를 지우거나 옮겨서 구조화 조건이 근거 없이 남는 것도 막는다. 조건과 함께 지우는 것은 허용.
create function mypoly.keep_evidence() returns trigger language plpgsql as $$
begin
  if exists (
    select 1 from mypoly.policy_conditions c
    where c.policy_id = old.policy_id and c.node_id = old.node_id and c.constraint_state in ('specified', 'none')
      and not exists (select 1 from mypoly.condition_evidence e where e.policy_id = c.policy_id and e.node_id = c.node_id)
  ) then
    raise exception 'condition %/% needs evidence', old.policy_id, old.node_id;
  end if;
  return null;
end $$;
create constraint trigger evidence_kept after update or delete on mypoly.condition_evidence
  deferrable initially deferred for each row execute function mypoly.keep_evidence();

-- ---- 철회 데이터 삭제 -------------------------------------------------------
-- 소유자만 실행한다. 승인된 요청만, 해당 권한이 실제로 철회된 출처만 삭제한다.
-- 새 파생 저장소(캐시, 검색 색인, Embedding 등)를 추가하면 이 두 함수에 반드시 넣는다.

-- 이 출처에 속했던 정책 ID (이미 지워져 변경 이력에만 남은 것 포함)
create function mypoly.source_policy_ids(p_source text) returns setof text language sql stable as $$
  select id from mypoly.policies where source_id = p_source
  union
  select policy_id from mypoly.policy_change_log where table_name = 'policies' and old_row ->> 'source_id' = p_source
$$;

create function mypoly.deletion_residue(p_source text, p_scope text, p_ids text[]) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'policies', (select count(*) from mypoly.policies where source_id = p_source or id = any (p_ids)),
    'categories', (select count(*) from mypoly.policy_categories where policy_id = any (p_ids)),
    'regions', (select count(*) from mypoly.policy_regions where policy_id = any (p_ids)),
    'conditions', (select count(*) from mypoly.policy_conditions where policy_id = any (p_ids)),
    'evidence', (select count(*) from mypoly.condition_evidence where policy_id = any (p_ids) or source_id = p_source),
    'duplicates', (select count(*) from mypoly.duplicate_candidates where policy_a = any (p_ids) or policy_b = any (p_ids)),
    'change_log', (select count(*) from mypoly.policy_change_log where policy_id = any (p_ids)),
    'review_text', (select count(*) from mypoly.policy_reviews
                    where policy_id = any (p_ids) and (note is not null or source_url is not null or source_hash is not null)),
    'raw_records', case when p_scope = 'all' then (select count(*) from mypoly.policy_source_records where source_id = p_source) else 0 end,
    'organizations', case when p_scope = 'all' then (select count(*) from mypoly.organizations where source_id = p_source) else 0 end,
    'region_map', case when p_scope = 'all' then (select count(*) from mypoly.source_region_map where source_id = p_source) else 0 end
  )
$$;

-- 백업을 복구한 뒤에는 실행했던 요청을 다시 실행한다. 여러 번 실행해도 안전하다.
create function mypoly.execute_deletion(p_request bigint) returns jsonb language plpgsql as $$
declare
  req mypoly.deletion_requests%rowtype;
  ids text[];
  before jsonb;
  after jsonb;
begin
  select * into req from mypoly.deletion_requests where id = p_request for update;
  if not found then raise exception 'deletion request % does not exist', p_request; end if;
  if req.approved_on is null then raise exception 'deletion request % is not approved', p_request; end if;
  -- 철회되지 않은 출처를 실수로 지우지 않는다.
  if not exists (
    select 1 from mypoly.sources s where s.id = req.source_id
  ) or (
    select count(*) from mypoly.source_permissions p
    where p.source_id = req.source_id and p.status = 'allowed'
      and p.permission = any (case when req.scope = 'all' then array['collect', 'store'] else array['process'] end)
  ) = (case when req.scope = 'all' then 2 else 1 end) then
    raise exception 'permissions of source % are not revoked for scope %', req.source_id, req.scope;
  end if;

  ids := array(select mypoly.source_policy_ids(req.source_id));
  before := mypoly.deletion_residue(req.source_id, req.scope, ids);

  if req.scope = 'all' then
    delete from mypoly.policy_source_records where source_id = req.source_id;
    delete from mypoly.organizations where source_id = req.source_id;
    delete from mypoly.source_region_map where source_id = req.source_id;
  end if;
  delete from mypoly.policies where source_id = req.source_id;
  -- 삭제하면서 생긴 사본까지 지운다.
  delete from mypoly.policy_change_log where policy_id = any (ids);
  -- 감사 기록은 누가·언제·무엇을 했는지만 남긴다.
  update mypoly.policy_reviews set note = null, source_url = null, source_hash = null where policy_id = any (ids);

  after := mypoly.deletion_residue(req.source_id, req.scope, ids);
  if exists (select 1 from jsonb_each_text(after) where value <> '0') then
    raise exception 'deletion incomplete: %', after;
  end if;
  update mypoly.deletion_requests set executed_at = now(), deleted = before where id = p_request;
  return before;
end $$;

-- ---- 공개 조회용 뷰 (검수 기록·원본·이력은 담지 않는다) ----------------------

-- 공개하려면 지금도 수집·저장·가공·게시 권한이 모두 있어야 한다. 하나라도 철회되면 즉시 빠진다 (D-80).
-- 외부 AI 전송(ai_transfer)과 상업 이용(commercial)은 별도로 관리한다.
create view mypoly.published_policies with (security_barrier) as
  select id, source_id, external_id, data_origin, type, title, summary, benefit_text, situation_tags, goal_tags,
         audience, delivery, open_to_other_regions_from, region_signal, apply_period_type, apply_start, apply_end,
         apply_end_time, apply_period_text, apply_first_come, apply_budget_limited, apply_extension_mentioned,
         apply_multiple_rounds, apply_extended_end, apply_method, documents, operator_name, contact, source_url,
         apply_url, program_year, round, collected_at, verified_at, anomaly, eligibility_completeness, preferences,
         review_status, reviewed_at, reviewer_role_id, review_reason, publish_state
  from mypoly.policies
  where publish_state = 'published'
    and mypoly.can(source_id, 'collect') and mypoly.can(source_id, 'store')
    and mypoly.can(source_id, 'process') and mypoly.can(source_id, 'publish');

create view mypoly.published_categories with (security_barrier) as
  select c.* from mypoly.policy_categories c join mypoly.published_policies p on p.id = c.policy_id;
create view mypoly.published_conditions with (security_barrier) as
  select c.* from mypoly.policy_conditions c join mypoly.published_policies p on p.id = c.policy_id;
create view mypoly.published_evidence with (security_barrier) as
  select e.* from mypoly.condition_evidence e join mypoly.published_policies p on p.id = e.policy_id;
create view mypoly.published_sources with (security_barrier) as
  select id, name, url, method, is_mock, enabled, authority, attribution from mypoly.sources where enabled;
create view mypoly.published_permissions with (security_barrier) as
  select p.source_id, p.permission, p.status, p.evidence, p.checked_at, p.checked_by_role, p.conditions
  from mypoly.source_permissions p join mypoly.published_sources s on s.id = p.source_id;

-- ---- 접근 권한 --------------------------------------------------------------
-- mypoly_reader: 사용자 요청을 처리하는 서버. 공개 뷰만 읽는다.
-- mypoly_ingest: 수집·검수 작업. 쓰기 가능. 사용자 요청 경로에서 쓰지 않는다.

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'mypoly_reader') then create role mypoly_reader nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'mypoly_ingest') then create role mypoly_ingest nologin; end if;
end $$;

revoke all on schema mypoly from public;
revoke all on all tables in schema mypoly from public;
revoke all on all functions in schema mypoly from public;

grant usage on schema mypoly to mypoly_reader, mypoly_ingest;
grant select on mypoly.published_policies, mypoly.published_categories, mypoly.published_conditions,
  mypoly.published_evidence, mypoly.published_sources, mypoly.published_permissions,
  mypoly.categories, mypoly.regions, mypoly.region_successions, mypoly.environment
  to mypoly_reader;
grant execute on function mypoly.can(text, text) to mypoly_reader, mypoly_ingest;
grant select, insert, update, delete on all tables in schema mypoly to mypoly_ingest;
grant usage on all sequences in schema mypoly to mypoly_ingest;
-- 이력은 트리거만 쓴다. 검수 기록은 추가만 할 수 있다.
revoke insert, update, delete on mypoly.policy_change_log, mypoly.source_permission_history from mypoly_ingest;
revoke update, delete on mypoly.policy_reviews from mypoly_ingest;
-- 출처·이용 권한·환경은 Migration 소유자만 바꾼다. 수집·검수 작업이 스스로 권한을 허용할 수 없다.
revoke insert, update, delete on mypoly.environment, mypoly.sources, mypoly.source_permissions, mypoly.deletion_requests
  from mypoly_ingest;

-- 모든 테이블에 RLS. 정책이 없는 역할은 아무 행도 보지 못한다.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'mypoly' loop
    execute format('alter table mypoly.%I enable row level security', t);
    execute format('create policy ingest_all on mypoly.%I for all to mypoly_ingest using (true) with check (true)', t);
  end loop;
end $$;

create policy reader_categories on mypoly.categories for select to mypoly_reader using (true);
create policy reader_regions on mypoly.regions for select to mypoly_reader using (true);
create policy reader_successions on mypoly.region_successions for select to mypoly_reader using (true);
create policy reader_environment on mypoly.environment for select to mypoly_reader using (true);

-- Supabase의 공개 역할에는 아무 권한도 주지 않는다.
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on schema mypoly from %I', r);
      execute format('revoke all on all tables in schema mypoly from %I', r);
    end if;
  end loop;
end $$;

commit;
