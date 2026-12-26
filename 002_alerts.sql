alter table batches add column if not exists handled text;
grant update (handled) on batches to authenticated;

create table if not exists push_subs (endpoint text primary key, user_id uuid not null references auth.users on delete cascade, sub jsonb not null);
create table if not exists push_log (batch_id uuid primary key references batches on delete cascade, sent_at timestamptz not null default now());
create table if not exists push_keys (id int primary key check (id = 1), keys jsonb not null);
alter table push_subs enable row level security;
alter table push_log enable row level security;
alter table push_keys enable row level security;
revoke all on push_subs, push_log, push_keys from anon, authenticated;

create or replace function save_sub(s jsonb) returns void language sql security definer set search_path = public as $$
  insert into push_subs values (s->>'endpoint', auth.uid(), s)
  on conflict (endpoint) do update set user_id = excluded.user_id, sub = excluded.sub
$$;
revoke execute on function save_sub(jsonb) from public, anon;
grant execute on function save_sub(jsonb) to authenticated;
notify pgrst, 'reload schema';
