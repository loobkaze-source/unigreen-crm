-- 0071: A job's part line can name the catalogue item it came from.
--
-- Until now a technician typed every part by hand, so "Pull rod assembly" on
-- one job could be any of three different part numbers at three prices. The
-- work-order cards now offer the products catalogue (คลังอะไหล่ — e.g. the
-- VRU Stage II contract price list) as a picker; choosing an item fills the
-- line's name, unit and price, and records which item it was here.
--
-- The line keeps its own copy of name / unit / unit_price: a price list
-- changes, and a job already done must still show what it was charged at.
-- Nullable, because typed-in lines (labour, one-off purchases) stay allowed.

alter table public.work_order_parts
  add column if not exists product_id uuid
    references public.products(id) on delete set null;

create index if not exists idx_wo_parts_product
  on public.work_order_parts(product_id);
