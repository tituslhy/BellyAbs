-- Lets a separate login, such as the Claude connector's, work on one other person's diary.
-- Only the database's owner can add or remove a link. Removing it cuts the helper off at once.
create table public.diary_helpers (
  helper_id uuid primary key references auth.users (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  check (helper_id <> owner_id)
);

alter table public.diary_helpers enable row level security;
revoke all on public.diary_helpers from public, anon, authenticated;
grant select on public.diary_helpers to authenticated;

create policy "read your own link" on public.diary_helpers for select to authenticated using ((select auth.uid()) = helper_id);

create policy "help read entries" on public.entries for select to authenticated
  using (user_id = (select owner_id from public.diary_helpers where helper_id = (select auth.uid())));
create policy "help add entries" on public.entries for insert to authenticated
  with check (user_id = (select owner_id from public.diary_helpers where helper_id = (select auth.uid())));
create policy "help change entries" on public.entries for update to authenticated
  using (user_id = (select owner_id from public.diary_helpers where helper_id = (select auth.uid())))
  with check (user_id = (select owner_id from public.diary_helpers where helper_id = (select auth.uid())));
create policy "help delete entries" on public.entries for delete to authenticated
  using (user_id = (select owner_id from public.diary_helpers where helper_id = (select auth.uid())));

create policy "help read favourites" on public.favourites for select to authenticated
  using (user_id = (select owner_id from public.diary_helpers where helper_id = (select auth.uid())));
create policy "help read preferences" on public.preferences for select to authenticated
  using (user_id = (select owner_id from public.diary_helpers where helper_id = (select auth.uid())));

create policy "help read bao lines" on public.bao_lines for select to authenticated
  using (user_id = (select owner_id from public.diary_helpers where helper_id = (select auth.uid())));
create policy "help add bao lines" on public.bao_lines for insert to authenticated
  with check (user_id = (select owner_id from public.diary_helpers where helper_id = (select auth.uid())));
create policy "help change bao lines" on public.bao_lines for update to authenticated
  using (user_id = (select owner_id from public.diary_helpers where helper_id = (select auth.uid())))
  with check (user_id = (select owner_id from public.diary_helpers where helper_id = (select auth.uid())));
