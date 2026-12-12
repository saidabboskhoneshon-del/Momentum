-- Momentum v15: облачное хранилище (одна запись состояния на пользователя), push-подписки, напоминания
create table public.app_state(
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.app_state enable row level security;
create policy "own state select" on public.app_state for select using (auth.uid()=user_id);
create policy "own state insert" on public.app_state for insert with check (auth.uid()=user_id);
create policy "own state update" on public.app_state for update using (auth.uid()=user_id) with check (auth.uid()=user_id);

create table public.push_subs(
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
alter table public.push_subs enable row level security;
create policy "own subs all" on public.push_subs for all using (auth.uid()=user_id) with check (auth.uid()=user_id);

create table public.reminders(
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null,
  fire_at timestamptz not null,
  title text not null,
  body text not null default '',
  sent boolean not null default false,
  unique(user_id,key)
);
create index reminders_due on public.reminders(fire_at) where not sent;
alter table public.reminders enable row level security;
create policy "own rem select" on public.reminders for select using (auth.uid()=user_id);

-- клиент присылает полный список будущих напоминаний; уже отправленные не трогаем
create or replace function public.set_reminders(items jsonb)
returns void language plpgsql security definer set search_path=public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not authenticated'; end if;
  delete from reminders where user_id=uid and not sent;
  insert into reminders(user_id,key,fire_at,title,body)
  select uid, left(x->>'key',200), (x->>'at')::timestamptz, left(coalesce(x->>'title',''),200), left(coalesce(x->>'body',''),300)
  from jsonb_array_elements(coalesce(items,'[]'::jsonb)) x
  where (x->>'at')::timestamptz > now() - interval '5 minutes'
  limit 500
  on conflict (user_id,key) do nothing;
  delete from reminders where user_id=uid and sent and fire_at < now() - interval '3 days';
end $$;
revoke all on function public.set_reminders(jsonb) from public, anon;
grant execute on function public.set_reminders(jsonb) to authenticated;

-- служебные секреты (VAPID, cron, владелец AI): RLS без политик = доступ только service role
create table public.app_secrets(name text primary key, value text not null);
alter table public.app_secrets enable row level security;
