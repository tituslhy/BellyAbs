-- One row per day: a short line that Claude leaves for Har Kow or Coach Cheong Fun to say. Each has its own table, as
-- Bao and Dr. Siew Mai do. Only a key that opens a diary writes them, and only the diary's owner reads them.
create table public.kow_lines (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day text not null check (day ~ '^\d{4}-\d{2}-\d{2}$'),
  line text not null check (char_length(line) between 1 and 160),
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);
create table public.coach_lines (like public.kow_lines including all);
alter table public.coach_lines add foreign key (user_id) references auth.users (id) on delete cascade;

alter table public.kow_lines enable row level security;
alter table public.coach_lines enable row level security;
revoke all on public.kow_lines, public.coach_lines from public, anon, authenticated;
grant select on public.kow_lines, public.coach_lines to authenticated;
grant select, insert, update on public.kow_lines, public.coach_lines to anon; -- only with a key that opens a diary

create policy "read your own kow lines" on public.kow_lines for select to authenticated using ((select auth.uid()) = user_id);
create policy "key reads kow lines" on public.kow_lines for select to anon using (user_id = (select private.diary_for_key()));
create policy "key adds kow lines" on public.kow_lines for insert to anon with check (user_id = (select private.diary_for_key()));
create policy "key changes kow lines" on public.kow_lines for update to anon using (user_id = (select private.diary_for_key())) with check (user_id = (select private.diary_for_key()));

create policy "read your own coach lines" on public.coach_lines for select to authenticated using ((select auth.uid()) = user_id);
create policy "key reads coach lines" on public.coach_lines for select to anon using (user_id = (select private.diary_for_key()));
create policy "key adds coach lines" on public.coach_lines for insert to anon with check (user_id = (select private.diary_for_key()));
create policy "key changes coach lines" on public.coach_lines for update to anon using (user_id = (select private.diary_for_key())) with check (user_id = (select private.diary_for_key()));
