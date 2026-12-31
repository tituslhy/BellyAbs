-- One row per meal or drink. IDs come from the app and are only unique per person.
create table public.entries (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 200),
  details jsonb not null check (
    jsonb_typeof(details) = 'object'
    and octet_length(details::text) <= 8192
    and coalesce(details->>'id' = id, false)
    and coalesce(details->>'date' ~ '^\d{4}-\d{2}-\d{2}$', false)
  ),
  day text generated always as (details->>'date') stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index entries_by_day on public.entries (user_id, day);

-- One row per saved favourite. The ID is the meal's name, tidied up by the app.
create table public.favourites (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 200),
  details jsonb not null check (
    jsonb_typeof(details) = 'object'
    and octet_length(details::text) <= 8192
    and coalesce(details->>'id' = id, false)
  ),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- One row per person: name, birthday and whether Bao keeps quiet.
create table public.preferences (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  details jsonb not null check (jsonb_typeof(details) = 'object' and octet_length(details::text) <= 8192),
  updated_at timestamptz not null default now()
);

alter table public.entries enable row level security;
alter table public.favourites enable row level security;
alter table public.preferences enable row level security;

-- Signed-out visitors get nothing. Signed-in people get only their own rows.
revoke all on public.entries, public.favourites, public.preferences from public, anon, authenticated;
grant select, insert, update, delete on public.entries, public.favourites, public.preferences to authenticated;

create policy "read your own entries" on public.entries for select to authenticated using ((select auth.uid()) = user_id);
create policy "add your own entries" on public.entries for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change your own entries" on public.entries for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "delete your own entries" on public.entries for delete to authenticated using ((select auth.uid()) = user_id);

create policy "read your own favourites" on public.favourites for select to authenticated using ((select auth.uid()) = user_id);
create policy "add your own favourites" on public.favourites for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change your own favourites" on public.favourites for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "delete your own favourites" on public.favourites for delete to authenticated using ((select auth.uid()) = user_id);

create policy "read your own preferences" on public.preferences for select to authenticated using ((select auth.uid()) = user_id);
create policy "add your own preferences" on public.preferences for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change your own preferences" on public.preferences for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "delete your own preferences" on public.preferences for delete to authenticated using ((select auth.uid()) = user_id);

-- Saves a meal, and optionally its favourite, together or not at all. Repeating it is harmless.
create function public.save_meal(meal jsonb, favourite_id text default null) returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  insert into public.entries (id, details) values (meal->>'id', meal)
  on conflict (user_id, id) do update set details = excluded.details, updated_at = now();
  if favourite_id is not null then
    insert into public.favourites (id, details) values (favourite_id, meal || jsonb_build_object('id', favourite_id))
    on conflict (user_id, id) do update set details = excluded.details, updated_at = now();
  end if;
end
$$;
revoke execute on function public.save_meal(jsonb, text) from public, anon;
grant execute on function public.save_meal(jsonb, text) to authenticated;
