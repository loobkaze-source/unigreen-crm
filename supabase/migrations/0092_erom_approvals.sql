-- ============================================================================
--  0092 — ขออนุมัติ EROM: asking a district engineer to approve, in one email,
--  the quotations of several warranty jobs that turned out to be chargeable.
--
--  erom_contacts        who the engineers are. Their names and addresses are
--                       data, loaded by scripts/import-erom-contacts.mjs; the
--                       page edits the addresses. This repository is public.
--  erom_sites           which engineer looks after which station, by its GSD ID.
--                       Loaded by the same script and read only in the app.
--  erom_approvals       one email: draft → sent → approved or rejected.
--  erom_approval_items  its rows, each a copy of what the email said, because
--                       a quotation edited later must not change what was asked.
--                       A quotation is in one email only; delete the email to
--                       ask again. Deleting the quotation leaves the row, which
--                       is the record of what was sent.
--
--  Everyone in the org reads; can_quote (0086) writes. New objects only, so it
--  can go before the deploy. It changes no case and blocks no billing.
--  Safe to re-run.
-- ============================================================================

create table if not exists public.erom_contacts (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  name        text not null check (btrim(name) <> ''),
  abbr        text not null check (btrim(abbr) <> ''),
  email       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (org_id, abbr)
);

create table if not exists public.erom_sites (
  id       uuid primary key default gen_random_uuid(),
  org_id   uuid not null references public.organizations(id) on delete cascade,
  gsd_id   text not null check (btrim(gsd_id) <> ''),
  erom_id  uuid not null references public.erom_contacts(id) on delete cascade,
  unique (org_id, gsd_id)
);
create index if not exists idx_erom_sites_erom on public.erom_sites(erom_id);
alter table public.erom_sites enable row level security;
drop policy if exists erom_sites_read on public.erom_sites;
create policy erom_sites_read on public.erom_sites for select to authenticated
  using (public.is_org_member(org_id));
revoke all on public.erom_sites from anon, authenticated;
grant select on public.erom_sites to authenticated;

create table if not exists public.erom_approvals (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  erom_id     uuid not null references public.erom_contacts(id) on delete restrict,
  kind        text not null check (kind in ('WF', 'WA')),
  batch_name  text not null check (btrim(batch_name) <> ''),
  subject     text not null check (btrim(subject) <> ''),
  cc          text not null default '',
  status      text not null default 'draft'
              check (status in ('draft', 'sent', 'approved', 'rejected')),
  sent_at     timestamptz,
  decided_at  timestamptz,
  created_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (org_id, batch_name)
);
create index if not exists idx_erom_approvals_erom on public.erom_approvals(erom_id);
create index if not exists idx_erom_approvals_created_by on public.erom_approvals(created_by);

create table if not exists public.erom_approval_items (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  approval_id   uuid not null references public.erom_approvals(id) on delete cascade,
  quotation_id  uuid unique references public.quotations(id) on delete set null,
  position      int not null,
  gsd_id        text not null default '',
  wo_no         text not null default '',
  station_name  text not null default '',
  description   text not null default '',
  amount        numeric(14,2) not null check (amount >= 0),
  reason        text not null check (btrim(reason) <> '')
);
create index if not exists idx_erom_approval_items_approval on public.erom_approval_items(approval_id);
create index if not exists idx_erom_approval_items_org on public.erom_approval_items(org_id);

do $$
declare t text;
begin
  foreach t in array array['erom_contacts', 'erom_approvals', 'erom_approval_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_org_member(org_id))', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.can_quote(org_id))', t || '_delete', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, delete on public.%I to authenticated', t);
    execute format('drop trigger if exists audit_%s on public.%I', t, t);
    execute format('create trigger audit_%s after insert or update or delete on public.%I for each row execute function public.audit_row()', t, t);
  end loop;
end $$;

-- An item is never changed, so only the other two can be updated.
grant update on public.erom_contacts, public.erom_approvals to authenticated;

drop policy if exists erom_contacts_insert on public.erom_contacts;
create policy erom_contacts_insert on public.erom_contacts for insert to authenticated
  with check (public.can_quote(org_id));
drop policy if exists erom_contacts_update on public.erom_contacts;
create policy erom_contacts_update on public.erom_contacts for update to authenticated
  using (public.can_quote(org_id)) with check (public.can_quote(org_id));

drop policy if exists erom_approvals_insert on public.erom_approvals;
create policy erom_approvals_insert on public.erom_approvals for insert to authenticated
  with check (public.can_quote(org_id)
    and exists (select 1 from public.erom_contacts e where e.id = erom_id and e.org_id = erom_approvals.org_id));
drop policy if exists erom_approvals_update on public.erom_approvals;
create policy erom_approvals_update on public.erom_approvals for update to authenticated
  using (public.can_quote(org_id))
  with check (public.can_quote(org_id)
    and exists (select 1 from public.erom_contacts e where e.id = erom_id and e.org_id = erom_approvals.org_id));

drop policy if exists erom_approval_items_insert on public.erom_approval_items;
create policy erom_approval_items_insert on public.erom_approval_items for insert to authenticated
  with check (public.can_quote(org_id)
    and exists (select 1 from public.erom_approvals a where a.id = approval_id and a.org_id = erom_approval_items.org_id)
    and exists (select 1 from public.quotations q where q.id = quotation_id and q.org_id = erom_approval_items.org_id));

drop trigger if exists set_updated_at on public.erom_contacts;
create trigger set_updated_at before update on public.erom_contacts
  for each row execute function public.set_updated_at();
drop trigger if exists set_updated_at on public.erom_approvals;
create trigger set_updated_at before update on public.erom_approvals
  for each row execute function public.set_updated_at();
