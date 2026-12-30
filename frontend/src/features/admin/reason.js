// Every override needs a reason, kept in the audit log. The server checks it again.
export const REASON_LABEL = 'Reason (kept in the audit log; no personal details)';

/** For react-hook-form's register(). */
export const REASON_RULES = {
  validate: (value) => value.trim().length >= 3 || 'Give a reason (at least 3 characters)',
};
