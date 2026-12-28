import { useEffect, useId, useRef } from 'react';
import Icon from './Icon';
import { modal } from '../ui/styles';

/** Accessible dialog: Escape and backdrop close it, focus moves inside and returns after. */
export default function Modal({ title, description, icon, iconTone = 'primary', onClose, children, maxWidth = 'max-w-md' }) {
  const titleId = useId();
  const descId = useId();
  const boxRef = useRef(null);

  useEffect(() => {
    const previous = document.activeElement;
    const box = boxRef.current;
    const first = box?.querySelector('input, textarea, select, button:not([data-close])');
    (first || box)?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
      if (e.key !== 'Tab' || !box) return;
      const items = [...box.querySelectorAll('button, input, textarea, select, a[href], [tabindex]:not([tabindex="-1"])')].filter(
        (el) => !el.disabled && el.offsetParent !== null
      );
      if (!items.length) return;
      const [a, z] = [items[0], items[items.length - 1]];
      if (e.shiftKey && document.activeElement === a) {
        e.preventDefault();
        z.focus();
      } else if (!e.shiftKey && document.activeElement === z) {
        e.preventDefault();
        a.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, [onClose]);

  const tones = {
    primary: 'bg-primary-container text-on-primary-container',
    warning: 'bg-warning-container text-warning',
    danger: 'bg-error-container text-danger',
  };

  return (
    <div className={modal.backdrop} onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        className={`${modal.box} ${maxWidth} p-gutter-xl flex flex-col gap-gutter-lg`}
      >
        <div className="flex items-start gap-gutter-md">
          {icon && (
            <div className={`w-10 h-10 rounded-md flex items-center justify-center shrink-0 ${tones[iconTone] || tones.primary}`}>
              <Icon name={icon} className="w-5 h-5" />
            </div>
          )}
          <div className="flex-1 min-w-0">
            <h2 id={titleId} className="text-headline-md text-on-surface">
              {title}
            </h2>
            {description && (
              <p id={descId} className="text-body-sm text-on-surface-variant mt-0.5">
                {description}
              </p>
            )}
          </div>
          {onClose && (
            <button
              type="button"
              data-close
              onClick={onClose}
              aria-label="Close"
              className="inline-flex items-center justify-center w-8 h-8 -mr-2 -mt-1 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-high cursor-pointer"
            >
              <Icon name="x" className="w-4 h-4" />
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}
