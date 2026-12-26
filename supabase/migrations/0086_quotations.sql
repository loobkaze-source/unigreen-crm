-- 0086: ใบเสนอราคา for a case, priced from the customer's own price list.
--
-- products.list_code   the item's number on the contract price list ("2.1",
--                      "F4"), printed in front of its name on the quotation.
--                      `sku` stays the maker's part number.
-- quotations           one document. It keeps its own copy of everything it
--                      prints, lines included: a price list changes, and a
--                      quotation already sent must not.
--
-- lines is an array of {product_id, code, name, note, qty, unit, unit_price}.
-- Totals are worked out from it (lib/quotation.ts), never stored.
--
-- The number (UNCL-202612-0001) is filled in by the form and can be typed over,
-- for one issued outside the CRM. It only has to be unique.
--
-- Everyone in the org may read. Customer Service, Dispatcher, Accounting and
-- admins write; lib/roles.ts canQuote holds the same rule. Safe to re-run.

alter table public.products add column if not exists list_code text;

create table if not exists public.quotations (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id) on delete cascade,
  case_id         uuid not null references public.cases(id) on delete cascade,
  quote_no        text not null,
  issue_date      date not null,
  customer_name   text not null,
  attention       text,
  tel             text,
  mobile          text,
  address         text,
  subject         text,
  station_name    text,
  location_code   text,
  wo_ref          text,
  wo_no           text,
  description     text,
  lines           jsonb not null default '[]'::jsonb,
  discount_pct    numeric(5,2) not null default 0,
  vat_pct         numeric(5,2) not null default 7,
  delivery        text,
  payment         text,
  valid_until     text,
  sale_contact    text,
  sale_phone      text,
  sale_email      text,
  prepared_by     text,
  prepared_title  text,
  approved_by     text,
  approved_title  text,
  created_by      uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint quotations_no       check (btrim(quote_no) <> ''),
  constraint quotations_lines    check (jsonb_typeof(lines) = 'array'),
  constraint quotations_discount check (discount_pct between 0 and 100),
  constraint quotations_vat      check (vat_pct between 0 and 100),
  unique (org_id, quote_no)
);
create index if not exists idx_quotations_case on public.quotations(case_id);
create index if not exists idx_quotations_created_by on public.quotations(created_by);

create or replace function public.can_quote(_org_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.organization_members m
     where m.org_id = _org_id
       and m.user_id = auth.uid()
       and (m.role in ('owner', 'admin')
            or m.app_roles && array['admin', 'Customer Service', 'Dispatcher', 'Accounting'])
  );
$$;
revoke all on function public.can_quote(uuid) from public, anon;
grant execute on function public.can_quote(uuid) to authenticated;

alter table public.quotations enable row level security;
drop policy if exists quotations_member_read on public.quotations;
create policy quotations_member_read on public.quotations for select to authenticated
  using (public.is_org_member(org_id));
drop policy if exists quotations_insert on public.quotations;
create policy quotations_insert on public.quotations for insert to authenticated
  with check (public.can_quote(org_id)
    and exists (select 1 from public.cases c where c.id = case_id and c.org_id = quotations.org_id));
drop policy if exists quotations_update on public.quotations;
create policy quotations_update on public.quotations for update to authenticated
  using (public.can_quote(org_id))
  with check (public.can_quote(org_id)
    and exists (select 1 from public.cases c where c.id = case_id and c.org_id = quotations.org_id));
drop policy if exists quotations_delete on public.quotations;
create policy quotations_delete on public.quotations for delete to authenticated
  using (public.can_quote(org_id));

revoke all on public.quotations from anon, authenticated;
grant select, insert, update, delete on public.quotations to authenticated;

drop trigger if exists set_updated_at on public.quotations;
create trigger set_updated_at before update on public.quotations
  for each row execute function public.set_updated_at();
drop trigger if exists audit_quotations on public.quotations;
create trigger audit_quotations after insert or update or delete on public.quotations
  for each row execute function public.audit_row();
