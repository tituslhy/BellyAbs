-- Bao's nudge, 2 hours after a usual meal time, when nothing has been logged around it.
-- Every half hour the database looks for anyone who is due, and only then wakes the "reminders" function.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- One row per person, so one device at a time. No time means no reminder for that meal.
-- Switching off empties the address and keeps "sent", so off-and-on again can't repeat a reminder.
create table public.reminders (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  -- The server posts to this address, so it may only be a real push service.
  endpoint text check (octet_length(endpoint) <= 1000 and endpoint ~ '^https://([a-z0-9-]+\.push\.apple\.com|fcm\.googleapis\.com|([a-z0-9-]+\.)?push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)/'),
  -- The ranges keep the meals apart. The notification's words rely on that (see scripts/sw.js).
  breakfast time check (breakfast between '06:00' and '09:30'),
  lunch time check (lunch between '11:00' and '14:30'),
  dinner time check (dinner between '17:00' and '20:30'),
  -- The last day each meal's reminder went out, like {"lunch": "2028-07-14"}.
  sent jsonb not null default '{}'
);

-- The public half of the key that signs the notifications. A phone needs it to accept them.
create table public.push_key (
  only_one boolean primary key default true check (only_one),
  key text not null
);

alter table public.reminders enable row level security;
alter table public.push_key enable row level security;
revoke all on public.reminders, public.push_key from public, anon, authenticated;
grant select on public.reminders, public.push_key to authenticated;
grant insert (user_id, endpoint, breakfast, lunch, dinner), update (user_id, endpoint, breakfast, lunch, dinner)
  on public.reminders to authenticated; -- never "sent"

create policy "read your own reminders" on public.reminders for select to authenticated using ((select auth.uid()) = user_id);
create policy "add your own reminders" on public.reminders for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change your own reminders" on public.reminders for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "read the push key" on public.push_key for select to authenticated using (true);

-- Who is due, in Singapore time. The hour-long window gives a refused reminder one more try.
-- A drink alone counts as breakfast, but not as lunch or dinner. Birthdays are a day off.
create function private.due_reminders(at timestamptz default now())
returns table (user_id uuid, endpoint text, meal text, day text, sent jsonb)
language sql stable security invoker set search_path = ''
as $$
  select r.user_id, r.endpoint, m.meal, to_char(t.clock, 'YYYY-MM-DD'), r.sent
  from public.reminders r
  cross join (select at at time zone 'Asia/Singapore' as clock) t
  cross join lateral (values ('breakfast', r.breakfast), ('lunch', r.lunch), ('dinner', r.dinner)) m (meal, eaten)
  where r.endpoint is not null
    and t.clock::time >= m.eaten + interval '2 hours'
    and t.clock::time < m.eaten + interval '3 hours'
    and r.sent ->> m.meal is distinct from to_char(t.clock, 'YYYY-MM-DD')
    and not exists (
      select 1 from public.entries e
      where e.user_id = r.user_id
        and e.day = to_char(t.clock, 'YYYY-MM-DD')
        and (m.meal = 'breakfast' or e.details ->> 'kind' = 'food')
        and e.details ->> 'time' between to_char(m.eaten - interval '2 hours', 'HH24:MI') and to_char(t.clock, 'HH24:MI')
    )
    and not exists (
      select 1 from public.preferences p
      where p.user_id = r.user_id and p.details ->> 'birthday' = to_char(t.clock, 'MM-DD')
    )
$$;

-- Marks them as sent before anything goes out, so two runs at once can't both send.
create function private.claim_reminders(at timestamptz default now())
returns table (user_id uuid, endpoint text, meal text)
language sql volatile security invoker set search_path = ''
as $$
  update public.reminders r set sent = r.sent || jsonb_build_object(d.meal, d.day)
  from private.due_reminders(at) d
  where r.user_id = d.user_id and r.sent = d.sent
  returning r.user_id, r.endpoint, d.meal
$$;

-- The password between the clock and the sender. Made here, kept in the vault, never in the code.
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'reminder_bell', 'Lets the half-hourly job call the reminders function')
where not exists (select 1 from vault.secrets where name = 'reminder_bell');

-- Does nothing until the project's address is in the vault as "project_url". The README says how.
create function private.ring_reminders() returns bigint
language sql volatile security invoker set search_path = ''
as $$
  select net.http_post(
    url := s.decrypted_secret || '/functions/v1/reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-reminder-bell', (select decrypted_secret from vault.decrypted_secrets where name = 'reminder_bell')
    )
  )
  from vault.decrypted_secrets s where s.name = 'project_url'
$$;

revoke execute on function private.due_reminders(timestamptz), private.claim_reminders(timestamptz), private.ring_reminders()
  from public, anon, authenticated;

select cron.schedule('meal-reminders', '*/30 * * * *',
  $$select private.ring_reminders() where exists (select 1 from private.due_reminders())$$);
