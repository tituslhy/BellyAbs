-- Lets Claude choose the words of Bao's notifications. They travel sealed, so that only the phone can read them.

-- What the phone needs the words sealed with. Without these it gets an empty push and picks a line of its own.
alter table public.reminders
  add column p256dh text check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  add column auth text check (auth ~ '^[A-Za-z0-9_-]{22}$');
grant insert (p256dh, auth), update (p256dh, auth) on public.reminders to authenticated;

-- Lines for a meal's reminder, used instead of the ones in the app. One a day, in turn.
create table public.nudge_lines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  meal text not null check (meal in ('breakfast', 'lunch', 'dinner')),
  line text not null check (char_length(line) between 1 and 160),
  unique (user_id, meal, line)
);
alter table public.nudge_lines enable row level security;
revoke all on public.nudge_lines from public, anon, authenticated;
grant select, insert, delete on public.nudge_lines to anon; -- only with a key that opens a diary

create policy "key reads nudge lines" on public.nudge_lines for select to anon using (user_id = (select private.diary_for_key()));
create policy "key adds nudge lines" on public.nudge_lines for insert to anon with check (user_id = (select private.diary_for_key()));
create policy "key deletes nudge lines" on public.nudge_lines for delete to anon using (user_id = (select private.diary_for_key()));

-- As before, and now with the phone's half of the seal and the line to send, if there is one.
drop function private.claim_reminders(timestamptz);
create function private.claim_reminders(at timestamptz default now())
returns table (user_id uuid, endpoint text, p256dh text, auth text, meal text, line text)
language sql volatile security invoker set search_path = ''
as $$
  update public.reminders r set sent = r.sent || jsonb_build_object(d.meal, d.day)
  from private.due_reminders(at) d
  where r.user_id = d.user_id and r.sent = d.sent
  returning r.user_id, r.endpoint, r.p256dh, r.auth, d.meal, (
    select l.line from public.nudge_lines l
    where l.user_id = d.user_id and l.meal = d.meal
    order by l.id
    limit 1 offset (d.day::date - date '2020-01-01') % (
      select greatest(count(*), 1) from public.nudge_lines c where c.user_id = d.user_id and c.meal = d.meal
    )
  )
$$;
revoke execute on function private.claim_reminders(timestamptz) from public, anon, authenticated;
