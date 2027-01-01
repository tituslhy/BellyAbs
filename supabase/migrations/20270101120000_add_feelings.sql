-- How the body feels. One row per bout, from start to finish, so a five-day cough is one row.
-- "last_day" is the last day it was known to be there. IDs come from the app and are only unique per person.
create table public.feelings (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 200),
  details jsonb not null check (
    jsonb_typeof(details) = 'object'
    and octet_length(details::text) <= 8192
    and coalesce(details->>'id' = id, false)
    and coalesce(details->>'date' ~ '^\d{4}-\d{2}-\d{2}$', false)
    and coalesce(details->>'last_day' ~ '^\d{4}-\d{2}-\d{2}$', false)
    and coalesce((details->>'last_day') collate "C" >= (details->>'date') collate "C", false)
  ),
  day text generated always as (details->>'date') stored,
  last_day text generated always as (details->>'last_day') stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.feelings enable row level security;

-- Signed-out visitors get nothing without a key that opens a diary. Signed-in people get only their own rows.
revoke all on public.feelings from public, anon, authenticated;
grant select, insert, update, delete on public.feelings to authenticated, anon;

create policy "read your own feelings" on public.feelings for select to authenticated using ((select auth.uid()) = user_id);
create policy "add your own feelings" on public.feelings for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change your own feelings" on public.feelings for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "delete your own feelings" on public.feelings for delete to authenticated using ((select auth.uid()) = user_id);

create policy "key reads feelings" on public.feelings for select to anon using (user_id = (select private.diary_for_key()));
create policy "key adds feelings" on public.feelings for insert to anon with check (user_id = (select private.diary_for_key()));
create policy "key changes feelings" on public.feelings for update to anon using (user_id = (select private.diary_for_key())) with check (user_id = (select private.diary_for_key()));
create policy "key deletes feelings" on public.feelings for delete to anon using (user_id = (select private.diary_for_key()));

-- One row per day: a short line that Claude leaves for Doctor Siu Mai to say. Apart from Bao's lines, because a copy
-- of the app from before this would have Bao say hers.
create table public.doctor_lines (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day text not null check (day ~ '^\d{4}-\d{2}-\d{2}$'),
  line text not null check (char_length(line) between 1 and 160),
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

alter table public.doctor_lines enable row level security;
revoke all on public.doctor_lines from public, anon, authenticated;
grant select on public.doctor_lines to authenticated;
grant select, insert, update on public.doctor_lines to anon; -- only with a key that opens a diary

create policy "read your own doctor lines" on public.doctor_lines for select to authenticated using ((select auth.uid()) = user_id);
create policy "key reads doctor lines" on public.doctor_lines for select to anon using (user_id = (select private.diary_for_key()));
create policy "key adds doctor lines" on public.doctor_lines for insert to anon with check (user_id = (select private.diary_for_key()));
create policy "key changes doctor lines" on public.doctor_lines for update to anon using (user_id = (select private.diary_for_key())) with check (user_id = (select private.diary_for_key()));
