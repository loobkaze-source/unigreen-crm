import type { WorkOrderFormOptions } from "./form-options";

/**
 * The work-order form's options, kept for the life of the page. In a module of
 * its own so a screen that changes what the form offers (a team's leader or
 * members) can drop it without pulling in the form.
 */
export const formOptionsCache: { current: { at: number; data: WorkOrderFormOptions } | null } = {
  current: null,
};

export function forgetFormOptions() {
  formOptionsCache.current = null;
}
