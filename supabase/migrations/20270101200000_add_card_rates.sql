-- What each of the person's cards gives back. The rules are data that only their diary holds, one row per card,
-- under the card's ID. Rewards are worked out from the spending each time, never stored.
create table public.card_rates (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 80),
  details jsonb not null check (
    jsonb_typeof(details) = 'object'
    and octet_length(details::text) <= 262144
    and coalesce(details->>'id' = id, false)
    and coalesce(jsonb_typeof(details->'versions') = 'array', false)
  ),
  -- S$ a mile is worth to them. On its own, so changing it can't overwrite rates saved meanwhile.
  mile_value numeric check (mile_value >= 0 and mile_value <= 1),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.card_rates enable row level security;

-- Signed-out visitors get nothing without a key that opens a diary. Signed-in people get only their own rows.
revoke all on public.card_rates from public, anon, authenticated;
grant select, insert, update on public.card_rates to authenticated, anon;

create policy "read your own card rates" on public.card_rates for select to authenticated using ((select auth.uid()) = user_id);
create policy "add your own card rates" on public.card_rates for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change your own card rates" on public.card_rates for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "key reads card rates" on public.card_rates for select to anon using (user_id = (select private.diary_for_key()));
create policy "key adds card rates" on public.card_rates for insert to anon with check (user_id = (select private.diary_for_key()));
create policy "key changes card rates" on public.card_rates for update to anon using (user_id = (select private.diary_for_key())) with check (user_id = (select private.diary_for_key()));
