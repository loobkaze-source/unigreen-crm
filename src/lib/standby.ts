/**
 * Stand by: a technician at home who is ready to go to a site
 * (technician_standby, 0091). They can be given a job as usual. It says more
 * than ว่าง, and holds on a company holiday too.
 */

/** The longest one stretch may be; the calendar draws no more. */
export const MAX_STANDBY_DAYS = 31;

/** "Stand by", with the note when there is one. */
export const standbyLabel = (note: string) => (note ? `Stand by · ${note}` : "Stand by");
