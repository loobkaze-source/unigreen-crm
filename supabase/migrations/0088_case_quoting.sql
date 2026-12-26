-- 0088: A chargeable case waits for its quotation before it is billed.
--
-- 'quoting' (ทำใบเสนอราคา) sits between the end of the work and 'billing'
-- (วางบิล). Closing a Shell case with a job marked มีค่าซ่อม lands it here until
-- it has a quotation; lib/case-billing.ts holds the rule. Other customers'
-- cases have no quotation in the CRM and still go straight to 'billing'.
--
-- Cases already at 'billing' are left as they are. Must go before the deploy:
-- the app writes the new value. Safe to run more than once.
alter type public.case_status add value if not exists 'quoting' before 'billing';
