-- One row per day: a short line that Claude leaves for Bao to say.
create table public.bao_lines (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day text not null check (day ~ '^\d{4}-\d{2}-\d{2}$'),
  line text not null check (char_length(line) between 1 and 160),
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

alter table public.bao_lines enable row level security;

-- Signed-out visitors get nothing. Signed-in people get only their own rows.
revoke all on public.bao_lines from public, anon, authenticated;
grant select, insert, update, delete on public.bao_lines to authenticated;

create policy "read your own bao lines" on public.bao_lines for select to authenticated using ((select auth.uid()) = user_id);
create policy "add your own bao lines" on public.bao_lines for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change your own bao lines" on public.bao_lines for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "delete your own bao lines" on public.bao_lines for delete to authenticated using ((select auth.uid()) = user_id);
