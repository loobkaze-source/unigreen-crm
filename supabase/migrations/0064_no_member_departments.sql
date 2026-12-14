-- Departments no longer scope what a user sees: everyone who can open the
-- deals page or the service board sees every board on it.
--
-- organization_members.department and invites.department are kept (the
-- handle_new_user trigger still copies one into the other) but cleared, and
-- the app no longer reads or writes them. deals.department is a different
-- thing — the pipeline board a deal sits on — and stays as it is.

update public.organization_members set department = null where department is not null;
update public.invites set department = null where department is not null;
