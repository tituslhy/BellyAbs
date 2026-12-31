-- Lets a helper, such as the Claude connector, open the one diary it is linked to with a key instead of signing in
-- each time. Supabase's front door sometimes turns sign-ins from its own servers away.
-- The helper signs in once to store a fingerprint of its key. The key itself is never stored.
-- Removing the helper's link removes its key too, and cuts it off at once.
create table public.diary_keys (
  helper_id uuid primary key default auth.uid() references public.diary_helpers (helper_id) on delete cascade,
  fingerprint text not null unique check (fingerprint ~ '^[0-9a-f]{64}$')
);

alter table public.diary_keys enable row level security;
revoke all on public.diary_keys from public, anon, authenticated;
grant select, insert, update on public.diary_keys to authenticated;

create policy "read your own key" on public.diary_keys for select to authenticated using ((select auth.uid()) = helper_id);
create policy "add your own key" on public.diary_keys for insert to authenticated with check ((select auth.uid()) = helper_id);
create policy "change your own key" on public.diary_keys for update to authenticated using ((select auth.uid()) = helper_id) with check ((select auth.uid()) = helper_id);

-- Whose diary the key sent with this request opens, if any. Kept out of the API's reach.
create schema private;
revoke all on schema private from public;
grant usage on schema private to anon;
create function private.diary_for_key() returns uuid
language sql stable security definer set search_path = ''
as $$
  select h.owner_id
  from public.diary_keys k join public.diary_helpers h on h.helper_id = k.helper_id
  where k.fingerprint = encode(sha256(convert_to(
    nullif(current_setting('request.headers', true), '')::json ->> 'x-bellyabs-key', 'UTF8')), 'hex')
$$;
revoke execute on function private.diary_for_key() from public, anon, authenticated;
grant execute on function private.diary_for_key() to anon;

-- Without a key that opens a diary, every rule below matches nothing.
grant select on public.diary_helpers, public.favourites to anon;
grant select, insert, update, delete on public.entries to anon;
grant select, insert, update on public.bao_lines to anon;

create policy "key reads its link" on public.diary_helpers for select to anon using (owner_id = (select private.diary_for_key()));
create policy "key reads entries" on public.entries for select to anon using (user_id = (select private.diary_for_key()));
create policy "key adds entries" on public.entries for insert to anon with check (user_id = (select private.diary_for_key()));
create policy "key changes entries" on public.entries for update to anon using (user_id = (select private.diary_for_key())) with check (user_id = (select private.diary_for_key()));
create policy "key deletes entries" on public.entries for delete to anon using (user_id = (select private.diary_for_key()));
create policy "key reads favourites" on public.favourites for select to anon using (user_id = (select private.diary_for_key()));
create policy "key reads bao lines" on public.bao_lines for select to anon using (user_id = (select private.diary_for_key()));
create policy "key adds bao lines" on public.bao_lines for insert to anon with check (user_id = (select private.diary_for_key()));
create policy "key changes bao lines" on public.bao_lines for update to anon using (user_id = (select private.diary_for_key())) with check (user_id = (select private.diary_for_key()));
