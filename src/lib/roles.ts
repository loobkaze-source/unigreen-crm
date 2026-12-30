/**
 * Business roles an admin can assign to a member. Kept in a plain module (NOT
 * a "use server" file) so it can be imported by Client Components — exports
 * from a "use server" file become server-action references, not the array.
 */
export const USER_ROLES = [
  "admin",
  "Sales",
  "Manager",
  "Technician",
  "Dispatcher",
  "Technical Supporter",
  "Customer Service",
  "Accounting",
  "Safety",
  "Project Manager",
  "Project Engineer",
] as const;

/** On a project site like a technician, but never sent on a service job. */
export const PROJECT_ENGINEER = "Project Engineer";

/** Roles that put a member on the technician roster (กองช่าง), so they can be
 *  taken for Site-Duty and have their own jobs page. */
export const ROSTER_ROLES = ["Technician", PROJECT_ENGINEER] as const;

/** Roles allowed to open/manage cases (admin can always do everything). */
export const CASE_ROLES = ["Customer Service", "Dispatcher"] as const;

export type UserRole = (typeof USER_ROLES)[number];

/** Roles allowed to see and work deals / the sales pipeline (admin always can). */
export const DEAL_ROLES = ["Sales"] as const;

export function canUseDeals(
  isAdmin: boolean,
  roles: readonly string[] | null | undefined
) {
  return isAdmin || hasRole(roles, ...DEAL_ROLES);
}

/** Roles that participate in a sales pipeline board. */
export const PIPELINE_ROLES = ["Sales", "Manager"] as const;

/** Roles that participate in a service board. */
export const SERVICE_ROLES = ["Dispatcher", "Technical Supporter", "Technician"] as const;

// ---------------------------------------------------------------------------
// Multi-role helpers. A member holds a SET of roles (organization_members
// .app_roles); `app_role` is only the mirrored primary one. Always ask "does
// this member hold role X" rather than comparing a single string.
// ---------------------------------------------------------------------------

/** True when the member holds any of `wanted`. */
export function hasRole(roles: readonly string[] | null | undefined, ...wanted: readonly string[]) {
  if (!roles?.length) return false;
  return wanted.some((w) => roles.includes(w));
}

/** The role shown where only one fits, and mirrored into `app_role`. */
export function primaryRole(roles: readonly string[] | null | undefined): string | null {
  if (!roles?.length) return null;
  return roles.includes("admin") ? "admin" : roles[0];
}

/** Roles that sign a job off as เสร็จสิ้น after the technician closes it (admin always can). */
export const APPROVE_ROLES = ["Dispatcher"] as const;

export function canApproveJobs(
  isAdmin: boolean,
  roles: readonly string[] | null | undefined
) {
  return isAdmin || hasRole(roles, ...APPROVE_ROLES);
}

/** Roles that may press รับงาน for a job's technician (admin always can). */
export const ACCEPT_FOR_ROLES = ["Dispatcher"] as const;

export function canAcceptForTechnician(
  isAdmin: boolean,
  roles: readonly string[] | null | undefined
) {
  return isAdmin || hasRole(roles, ...ACCEPT_FOR_ROLES);
}

/** Roles that put technicians on stand by (admin always can). The database holds
 *  the same rule: can_set_standby, migration 0091. */
export const STANDBY_ROLES = ["Dispatcher"] as const;

export function canSetStandby(
  isAdmin: boolean,
  roles: readonly string[] | null | undefined
) {
  return isAdmin || hasRole(roles, ...STANDBY_ROLES);
}

/** Roles that record a billed case as ชำระแล้ว (admin always can). */
export const SETTLE_ROLES = ["Accounting"] as const;

export function canSettleCases(
  isAdmin: boolean,
  roles: readonly string[] | null | undefined
) {
  return isAdmin || hasRole(roles, ...SETTLE_ROLES);
}

/** Roles that write a case's quotation (admin always can). The database holds
 *  the same rule: can_quote, migration 0086. */
export const QUOTE_ROLES = [...CASE_ROLES, ...SETTLE_ROLES] as const;

export function canQuote(isAdmin: boolean, roles: readonly string[] | null | undefined) {
  return isAdmin || hasRole(roles, ...QUOTE_ROLES);
}

/** Roles that take technicians for a project site — มอบหมาย Site-Duty (admin always
 *  can). The database holds the same rule: can_assign_site_duty, migration 0079. */
export const SITE_DUTY_ROLES = ["Project Manager"] as const;

export function canAssignSiteDuty(
  isAdmin: boolean,
  roles: readonly string[] | null | undefined
) {
  return isAdmin || hasRole(roles, ...SITE_DUTY_ROLES);
}

/** Who may raise a job: everyone but the field technicians, the Project
 *  Engineers and the Project Managers, who take people through Site-Duty. Someone who holds
 *  another role as well raises jobs by that one. */
export function canCreateJobs(
  isAdmin: boolean,
  roles: readonly string[] | null | undefined
) {
  const list = roles ?? [];
  return isAdmin || !list.length || list.some((r) => r !== "Project Manager" && !onRoster([r]));
}

/** Whether these roles put someone on the technician roster. */
export function onRoster(roles: readonly string[] | null | undefined) {
  return hasRole(roles, ...ROSTER_ROLES);
}

/** Who may look at everyone's queue from the field menu (คิวงานช่าง). A plain
 *  technician sees only their own calendar; the office has ปฏิทินช่าง. */
export function canSeeTeamQueue(
  isAdmin: boolean,
  roles: readonly string[] | null | undefined
) {
  return isAdmin || hasRole(roles, PROJECT_ENGINEER);
}

/** Field technicians get a reduced nav — but only when that is ALL they are.
 *  Someone who is Technician *and* Sales still needs the full app. A Project
 *  Engineer counts as field here: same pages, plus คิวงานช่าง. */
export function isTechnicianOnly(roles: readonly string[] | null | undefined) {
  const list = roles ?? [];
  return list.length > 0 && list.every((r) => onRoster([r]));
}
