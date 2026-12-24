-- ============================================================================
--  0082 — กิจกรรม: สอบ (exam), given to technicians like a meeting or a course
--
--  activity_technicians (0053) already says who is on an activity. The app now
--  uses it for ประชุม and สอบ as well as อบรม (src/lib/activity-types.ts); all
--  that is missing here is the type. Run it before the code that reads it is
--  deployed: asking for 'exam' without it is an error. Safe to re-run.
-- ============================================================================

alter type public.activity_type add value if not exists 'exam';
