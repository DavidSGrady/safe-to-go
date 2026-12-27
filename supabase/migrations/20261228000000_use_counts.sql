-- How often the things on the front page are used: "the menu was opened 40
-- times today". Totals only.
--
-- Unlike visit_record (20260919000000_visitor_counts.sql) this takes nothing
-- derived from the visitor: no IP hash, no country, no language. So there is
-- nothing here to purge, and two uses can never be tied to the same person.
-- The browser stores nothing either; it remembers in memory what it has already
-- sent, so each name counts at most once per page load and compares directly
-- with the pageviews of "/".
--
-- Purely additive: no existing table or function changes. The same egress rules
-- apply: returns void, never read from the browser, never in supabase_realtime.

create table public.visit_use_daily (
  day  date   not null,
  name text   not null check (name ~ '^[a-z0-9-]{1,32}$'),
  uses bigint not null default 0,
  primary key (day, name)
);

alter table public.visit_use_daily enable row level security;

create policy "admins read visit uses"
  on public.visit_use_daily for select using (public.is_admin());

-- Anon-callable like visit_record, and guarded the same way: the shared token,
-- today's rows only, and caps so that hammering it cannot grow the database.
-- Which names exist is decided in src/lib/uses.ts and enforced by api/visit.ts,
-- so a new button needs no migration.
create or replace function public.visit_use(_token text, _name text) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  max_names_per_day constant integer := 200;
  max_uses_per_day  constant bigint  := 1000000;
  _day date := (now() at time zone 'Europe/Copenhagen')::date;
begin
  if _token is null
     or _token <> (select token from visit_ingest_secret where id = 1) then
    return;
  end if;
  if _name is null or _name !~ '^[a-z0-9-]{1,32}$' then return; end if;

  update visit_use_daily set uses = least(uses + 1, max_uses_per_day)
   where day = _day and name = _name;
  if not found
     and (select count(*) from visit_use_daily where day = _day) < max_names_per_day then
    insert into visit_use_daily (day, name, uses) values (_day, _name, 1)
    on conflict (day, name) do update set uses = visit_use_daily.uses + 1;
  end if;
end;
$$;

revoke execute on function public.visit_use(text, text) from public;
grant  execute on function public.visit_use(text, text) to anon, authenticated;
