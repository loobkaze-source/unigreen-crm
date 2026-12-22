-- Jobs already turned down before 0072: no technician, still waiting, and the
-- last answer on them was a decline. Separate from 0072 because a new enum
-- value cannot be used in the transaction that adds it.
update public.work_orders w
set status = 'declined'
where w.technician_id is null
  and w.status in ('new', 'scheduled', 'on_hold')
  and (
    select r.response
    from public.work_order_responses r
    where r.work_order_id = w.id
    order by r.created_at desc
    limit 1
  ) = 'declined';
