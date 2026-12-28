/**
 * Class recipes from the WebConnect design system, so every screen uses the
 * same buttons, inputs, cards and alerts.
 */
const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-indigo focus-visible:ring-offset-2 focus-visible:ring-offset-surface';
const base = `inline-flex items-center justify-center gap-gutter-sm rounded font-medium transition-colors duration-state-change ease-state-change cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${focus}`;

export const btn = {
  primary: `${base} bg-primary text-on-primary hover:bg-brand-indigo text-label-lg px-gutter-lg py-2.5`,
  primarySm: `${base} bg-primary text-on-primary hover:bg-brand-indigo text-label-md px-gutter-md py-1.5`,
  secondary: `${base} bg-surface-container text-on-surface border border-outline-variant hover:bg-surface-high text-label-md px-gutter-md py-1.5`,
  ghost: `${base} text-on-surface-variant hover:text-on-surface hover:bg-surface-container text-label-md px-gutter-md py-1.5`,
  danger: `${base} bg-error text-on-error hover:bg-danger text-label-lg px-gutter-lg py-2.5`,
  dangerOutline: `${base} border border-danger/70 text-on-error-container hover:bg-error-container text-label-lg px-gutter-lg py-2`,
  icon: `${base} w-8 h-8 text-on-surface-variant hover:text-on-surface hover:bg-surface-container`,
  iconActive: `${base} w-8 h-8 bg-primary text-on-primary`,
};

export const input =
  'w-full px-gutter-md py-gutter-sm rounded bg-surface-lowest/90 border border-outline-variant text-body-md text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:border-brand-indigo focus:ring-2 focus:ring-brand-indigo/30 transition-colors duration-state-change disabled:opacity-60 disabled:cursor-not-allowed';

export const label = 'text-label-md text-on-surface';
export const hint = 'text-body-sm text-on-surface-variant';

export const card = 'rounded-lg bg-surface-container/80 backdrop-blur-xl border border-outline-variant/60 shadow-2xl';
export const panel = 'rounded-md bg-surface-container border border-outline-variant/60';

export const alert = {
  error: 'flex items-center gap-gutter-sm px-gutter-md py-gutter-sm rounded bg-error-container/90 border border-danger/50 text-on-error-container text-body-sm',
  warning: 'flex items-center gap-gutter-sm px-gutter-md py-gutter-sm rounded bg-warning-container/90 border border-warning/50 text-on-warning-container text-body-sm',
  success: 'flex items-center gap-gutter-sm px-gutter-md py-gutter-sm rounded bg-online-container/90 border border-online/50 text-on-online-container text-body-sm',
};

export const pill = {
  online: 'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-online-container text-on-online-container text-label-sm tabular-nums',
  neutral: 'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-surface-high text-on-surface-variant text-label-sm',
};

/** Unread count badge (keeps .bg-red-500, which the E2E tests look for). */
export const unreadBadge = 'min-w-5 h-5 px-1.5 rounded-full bg-red-500 text-white text-label-sm tabular-nums inline-flex items-center justify-center';

/** Segmented control (Chat / Whiteboard). */
export const segment = {
  wrap: 'inline-flex items-center p-0.5 rounded bg-surface-lowest border border-outline-variant',
  item: 'px-gutter-md py-1 rounded-sm text-label-md transition-colors duration-state-change cursor-pointer',
  on: 'bg-primary text-on-primary shadow-sm',
  off: 'text-on-surface-variant hover:text-on-surface',
};

export const modal = {
  backdrop: 'fixed inset-0 z-50 flex items-center justify-center p-gutter-lg bg-black/60 backdrop-blur-sm',
  box: 'w-full max-w-md rounded-lg bg-surface-container border border-outline-variant/60 shadow-2xl animate-surface-enter',
};
