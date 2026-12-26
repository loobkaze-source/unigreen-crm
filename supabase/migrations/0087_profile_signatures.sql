-- 0087: A person's signature belongs to their profile, and a quotation can be
-- signed with it.
--
-- The picture sits in a private bucket at <profile_id>/<file>. No
-- storage.objects policies on purpose, as for private-pages (0078): only the
-- service role reads or writes it, and the printed sheet, which has checked the
-- session, puts it on the paper. A signature must never have a public address.
--
-- quotations.prepared_by_id and approved_by_id are whose signatures go over
-- "Prepared by" and "Approved by". The printed names stay their own text, so an
-- old quotation keeps its wording.
--
-- Safe to run more than once. Can go before the deploy.
insert into storage.buckets (id, name, public)
values ('signatures', 'signatures', false)
on conflict (id) do update set public = false;

alter table public.profiles add column if not exists signature_path text;

-- People may edit their own profile row: this keeps them to their own folder.
alter table public.profiles drop constraint if exists profiles_signature_own;
alter table public.profiles add constraint profiles_signature_own
  check (signature_path is null or
         (starts_with(signature_path, id::text || '/') and position('..' in signature_path) = 0));

alter table public.quotations add column if not exists prepared_by_id uuid
  references public.profiles(id) on delete set null;
create index if not exists idx_quotations_prepared_by_id on public.quotations(prepared_by_id);
alter table public.quotations add column if not exists approved_by_id uuid
  references public.profiles(id) on delete set null;
create index if not exists idx_quotations_approved_by_id on public.quotations(approved_by_id);

notify pgrst, 'reload schema';
