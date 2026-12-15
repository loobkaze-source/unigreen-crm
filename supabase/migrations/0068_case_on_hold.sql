-- 0068: A case can be put on hold (พักไว้).
--
-- Some cases wait on something outside the team — a part on order, the
-- customer's go-ahead, a site that cannot be entered yet. Left as "open" or
-- "in progress" they read as work someone should be doing now; closed, they
-- drop out of sight before they are done. On hold says which it is.
--
-- Placed before 'closed' so the enum's order is the order a case moves through.
-- A held case is still open work: it stays on the service board, and closing
-- it is checked against its open jobs like any other.

alter type public.case_status add value if not exists 'on_hold' before 'closed';
