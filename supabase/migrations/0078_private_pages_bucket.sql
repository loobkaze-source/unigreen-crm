-- 0078: Private bucket for one-off internal pages that carry customer data
-- (e.g. a data-review sheet) and so cannot live in this public repository.
--
-- No storage.objects policies on purpose: only the service role can read or
-- write it. Pages are served by app routes that check the session first, under
-- `<org_id>/<file>`.
insert into storage.buckets (id, name, public)
values ('private-pages', 'private-pages', false)
on conflict (id) do update set public = false;
