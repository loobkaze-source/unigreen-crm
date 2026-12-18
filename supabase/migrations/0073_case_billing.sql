-- 0073: A closed case with a repair charge waits to be paid.
--
-- Closing a case that has a job marked มีค่าซ่อม (work_orders.billing = 'paid')
-- lands it in 'billing' (วางบิล) instead of 'closed', so admins can see what is
-- still to be collected. Accounting then moves it to 'settled' (ชำระแล้ว).
-- Named 'settled' because 'paid' already means "chargeable" on a work order.
--
-- Cases already closed are left as they are.
alter type public.case_status add value if not exists 'billing' after 'closed';
alter type public.case_status add value if not exists 'settled' after 'billing';
