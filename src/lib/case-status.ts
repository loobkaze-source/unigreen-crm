import type { CaseStatus } from "@/lib/database.types";

/**
 * The work on the case is over: closed outright, or closed and now being
 * quoted (ทำใบเสนอราคา), approved (ขออนุมัติใบเสนอราคา), billed (วางบิล) or paid for (ชำระแล้ว). Only the money is left to follow.
 */
export const isCaseClosed = (s: string) =>
  s === "closed" || s === "quoting" || s === "quote_approval" || s === "billing" || s === "settled";

/** What a member may do to a case's status. */
export type CaseStatusRights = {
  /** Runs cases: Customer Service, Dispatcher, admin. */
  canManage: boolean;
  /** Bills a quoted case and records payment: Accounting, admin. */
  canSettle: boolean;
};

/**
 * Whether a member may move a case from one status to another. Payment is
 * Accounting's to record and to take back, so ชำระแล้ว is reached only from
 * วางบิล and left only for it. Accounting may also send a quoted case on from
 * ทำใบเสนอราคา or ขออนุมัติใบเสนอราคา to วางบิล. Every other move belongs to those who run cases.
 */
export function canMoveCase(from: CaseStatus, to: CaseStatus, rights: CaseStatusRights): boolean {
  if (from === to) return true;
  if (to === "settled") return from === "billing" && rights.canSettle;
  if (from === "settled") return to === "billing" && rights.canSettle;
  if ((from === "quoting" || from === "quote_approval") && to === "billing")
    return rights.canManage || rights.canSettle;
  return rights.canManage;
}
