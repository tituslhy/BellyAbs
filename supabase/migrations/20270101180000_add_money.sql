-- Har Kow's books: spending that isn't a meal or a medical bill, bills that come round each month, and the
-- nicknames of the person's cards. Food and medical bills are read from the diary, never copied here.
create table public.expenses (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 200),
  details jsonb not null check (
    jsonb_typeof(details) = 'object'
    and octet_length(details::text) <= 8192
    and coalesce(details->>'id' = id, false)
    and coalesce(details->>'date' ~ '^\d{4}-\d{2}-\d{2}$', false)
    and coalesce(details->>'cents' ~ '^\d{1,12}$', false)
  ),
  day text generated always as (details->>'date') stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index expenses_by_day on public.expenses (user_id, day);

-- "added_through" is the last month this bill was written into expenses. It only moves forward,
-- so a month that was deleted is never added again.
create table public.regular_bills (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 150),
  details jsonb not null check (
    jsonb_typeof(details) = 'object'
    and octet_length(details::text) <= 8192
    and coalesce(details->>'id' = id, false)
    and coalesce(details->>'from' ~ '^20\d\d-(0[1-9]|1[0-2])$', false)
    and coalesce(details->>'day' ~ '^([1-9]|[12]\d|3[01])$', false)
    and coalesce(details->>'cents' ~ '^\d{1,12}$', false)
  ),
  added_through text check (added_through ~ '^20\d\d-(0[1-9]|1[0-2])$'),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- A card is a nickname with an ID that never changes. Never a card number. A removed card stays, marked as removed.
create table public.cards (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 80),
  details jsonb not null check (
    jsonb_typeof(details) = 'object'
    and octet_length(details::text) <= 1024
    and coalesce(details->>'id' = id, false)
    and coalesce(char_length(details->>'name') between 1 and 40, false)
    and coalesce(char_length(regexp_replace(details->>'name', '\D', '', 'g')) < 4, false)
  ),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.expenses enable row level security;
alter table public.regular_bills enable row level security;
alter table public.cards enable row level security;

-- Signed-out visitors get nothing without a key that opens a diary. Signed-in people get only their own rows.
revoke all on public.expenses, public.regular_bills, public.cards from public, anon, authenticated;
grant select, insert, update, delete on public.expenses, public.regular_bills to authenticated, anon;
grant select, insert, update on public.cards to authenticated, anon;

create policy "read your own expenses" on public.expenses for select to authenticated using ((select auth.uid()) = user_id);
create policy "add your own expenses" on public.expenses for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change your own expenses" on public.expenses for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "delete your own expenses" on public.expenses for delete to authenticated using ((select auth.uid()) = user_id);
create policy "key reads expenses" on public.expenses for select to anon using (user_id = (select private.diary_for_key()));
create policy "key adds expenses" on public.expenses for insert to anon with check (user_id = (select private.diary_for_key()));
create policy "key changes expenses" on public.expenses for update to anon using (user_id = (select private.diary_for_key())) with check (user_id = (select private.diary_for_key()));
create policy "key deletes expenses" on public.expenses for delete to anon using (user_id = (select private.diary_for_key()));

create policy "read your own regular bills" on public.regular_bills for select to authenticated using ((select auth.uid()) = user_id);
create policy "add your own regular bills" on public.regular_bills for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change your own regular bills" on public.regular_bills for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "delete your own regular bills" on public.regular_bills for delete to authenticated using ((select auth.uid()) = user_id);
create policy "key reads regular bills" on public.regular_bills for select to anon using (user_id = (select private.diary_for_key()));
create policy "key adds regular bills" on public.regular_bills for insert to anon with check (user_id = (select private.diary_for_key()));
create policy "key changes regular bills" on public.regular_bills for update to anon using (user_id = (select private.diary_for_key())) with check (user_id = (select private.diary_for_key()));
create policy "key deletes regular bills" on public.regular_bills for delete to anon using (user_id = (select private.diary_for_key()));

create policy "read your own cards" on public.cards for select to authenticated using ((select auth.uid()) = user_id);
create policy "add your own cards" on public.cards for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change your own cards" on public.cards for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "key reads cards" on public.cards for select to anon using (user_id = (select private.diary_for_key()));
create policy "key adds cards" on public.cards for insert to anon with check (user_id = (select private.diary_for_key()));
create policy "key changes cards" on public.cards for update to anon using (user_id = (select private.diary_for_key())) with check (user_id = (select private.diary_for_key()));

-- Writes every month that has come due into expenses, once. The app and the connector may both call it, so each
-- bill is locked while it is worked on. A day past the end of a month means the month's last day.
-- It runs with the caller's own rights, so the row rules above still decide whose bills it can touch.
create function public.add_due_bills(for_user uuid, today date default (now() at time zone 'Asia/Singapore')::date)
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  bill record;
  month date;
  due date;
  expense text;
  written integer;
  added integer := 0;
begin
  for bill in
    select id, details, added_through from public.regular_bills where user_id = for_user order by id for update
  loop
    month := greatest(
      ((bill.details->>'from') || '-01')::date,
      ((bill.added_through || '-01')::date + interval '1 month')::date
    );
    while month <= today loop
      due := month + (least((bill.details->>'day')::int, extract(day from month + interval '1 month - 1 day')::int) - 1);
      exit when due > today;
      expense := 'bill-' || bill.id || '-' || to_char(month, 'YYYY-MM');
      insert into public.expenses (user_id, id, details) values (for_user, expense, jsonb_build_object(
        'id', expense,
        'name', bill.details->'name',
        'category', bill.details->'category',
        'date', to_char(due, 'YYYY-MM-DD'),
        'cents', bill.details->'cents',
        'method', bill.details->'method',
        'merchant', bill.details->'merchant',
        'currency', bill.details->'currency',
        'online', bill.details->'online',
        'note', ''
      )) on conflict (user_id, id) do nothing;
      get diagnostics written = row_count;
      added := added + written;
      update public.regular_bills set added_through = to_char(month, 'YYYY-MM') where user_id = for_user and id = bill.id;
      month := (month + interval '1 month')::date;
    end loop;
  end loop;
  return added;
end
$$;
revoke execute on function public.add_due_bills(uuid, date) from public, anon, authenticated;
grant execute on function public.add_due_bills(uuid, date) to authenticated, anon;
