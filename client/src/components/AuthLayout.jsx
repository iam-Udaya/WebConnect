import { useState } from 'react';
import { LogoMark } from './Logo';
import Icon from './Icon';
import { card, input as inputCls, label as labelCls, alert } from '../ui/styles';

/** Centered brand header + glass card, shared by sign-in and register. */
export default function AuthLayout({ subtitle, children, footer }) {
  return (
    <main className="min-h-screen w-full bg-gradient-to-br from-surface-lowest via-surface to-primary-container/40 flex flex-col items-center justify-center px-gutter-lg py-section">
      <div className="flex flex-col items-center gap-gutter-sm mb-gutter-xl text-center">
        <div className="flex items-center gap-gutter-sm">
          <LogoMark size="lg" />
          <h1 className="text-display-lg-mobile sm:text-headline-lg text-on-surface tracking-tight">WebConnect</h1>
        </div>
        <p className="text-body-md text-on-surface-variant">{subtitle}</p>
      </div>
      <section className={`w-full max-w-md p-gutter-xl ${card} flex flex-col gap-gutter-lg animate-surface-enter`}>
        {children}
        {footer && <footer className="pt-gutter-md border-t border-outline-variant/50 text-center text-body-sm text-on-surface-variant">{footer}</footer>}
      </section>
    </main>
  );
}

export function FormError({ children }) {
  if (!children) return null;
  return (
    <div role="alert" className={alert.error}>
      <Icon name="alert-circle" className="w-[18px] h-[18px] text-danger" />
      <span>{children}</span>
    </div>
  );
}

export function Spinner({ className = 'h-4 w-4' }) {
  return (
    <svg className={`animate-spin ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
    </svg>
  );
}

/** Label + input, with optional hint, inline error and trailing slot. */
export function Field({ id, label, hint, error, children, trailing, ...inputProps }) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errId = error ? `${id}-error` : undefined;
  return (
    <div className="flex flex-col gap-gutter-xs">
      <label htmlFor={id} className={labelCls}>
        {label}
      </label>
      <div className="relative flex items-center">
        <input
          id={id}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={[hintId, errId].filter(Boolean).join(' ') || undefined}
          className={`${inputCls} ${trailing ? 'pr-10' : ''} ${error ? 'border-danger focus:border-danger focus:ring-danger/30' : ''}`}
          {...inputProps}
        />
        {trailing}
      </div>
      {hint && (
        <span id={hintId} className="text-body-sm text-on-surface-variant">
          {hint}
        </span>
      )}
      {error && (
        <span id={errId} role="alert" className="text-body-sm text-on-error-container flex items-center gap-1">
          <Icon name="alert-circle" className="w-[15px] h-[15px] text-danger" />
          <span>{error}</span>
        </span>
      )}
      {children}
    </div>
  );
}

export function PasswordField(props) {
  const [shown, setShown] = useState(false);
  return (
    <Field
      {...props}
      type={shown ? 'text' : 'password'}
      trailing={
        <button
          type="button"
          onClick={() => setShown((v) => !v)}
          aria-label={shown ? 'Hide password' : 'Show password'}
          aria-pressed={shown}
          className="absolute right-1 inline-flex items-center justify-center w-8 h-8 rounded text-on-surface-variant hover:text-on-surface cursor-pointer"
        >
          <Icon name={shown ? 'eye-off' : 'eye'} className="w-[18px] h-[18px]" />
        </button>
      }
    />
  );
}
