-- 0072: A product can belong to one customer's price list.
--
-- Contract price lists are per customer: the VRU Stage II list (Pricelist
-- BCP.xlsx) is Bangchak's (บริษัท บางจาก คอร์ปอเรชั่น จำกัด (มหาชน)), and
-- PTTOR has a list of its own. `company_id` names the customer a product's
-- price is for; null means a general item, offered on every job.
--
-- The work-order parts picker offers a job only its own customer's items plus
-- the general ones, so a Bangchak job never picks up a PTTOR price.
--
-- Data (applied to the live project 2026-12-17, not part of this file because
-- it names a row id): the 103 rows with source = 'Pricelist BCP.xlsx' were set
-- to the Bangchak company.

alter table public.products
  add column if not exists company_id uuid
    references public.companies(id) on delete set null;

create index if not exists idx_products_company
  on public.products(company_id);
