import { useEffect, useRef, useState } from 'react';
import { useTheme } from '../context/ThemeContext';
import Icon from './Icon';

const OPTIONS = [
  { id: 'light', icon: 'sun', label: 'Light' },
  { id: 'dark', icon: 'moon', label: 'Dark' },
  { id: 'system', icon: 'monitor', label: 'System' },
];

/** "Dark ▾" dropdown. compact = icon-only trigger (sidebar). */
export default function ThemeMenu({ compact = false, align = 'right' }) {
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const current = OPTIONS.find((o) => o.id === theme) || OPTIONS[1];

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (e.type === 'keydown' ? e.key === 'Escape' : !ref.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Theme: ${current.label}. Change theme`}
        title="Change theme"
        className={
          compact
            ? 'inline-flex items-center justify-center w-8 h-8 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors duration-state-change cursor-pointer'
            : 'inline-flex items-center justify-center gap-1.5 h-8 max-sm:w-8 sm:px-gutter-md rounded max-sm:text-on-surface-variant sm:bg-surface-container sm:border border-outline-variant text-label-md text-on-surface-variant hover:text-on-surface hover:bg-surface-high transition-colors duration-state-change cursor-pointer'
        }
      >
        <Icon name={current.icon} className="w-4 h-4" />
        {!compact && (
          <>
            <span className="hidden sm:inline">{current.label}</span>
            <Icon name="chevron-down" className="hidden sm:block w-3.5 h-3.5" />
          </>
        )}
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Theme preference"
          className={`absolute ${align === 'left' ? 'left-0' : 'right-0'} top-full mt-gutter-xs z-50 w-36 p-gutter-xs rounded-md bg-surface-container border border-outline-variant/60 shadow-2xl animate-surface-enter`}
        >
          {OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="menuitemradio"
              aria-checked={theme === opt.id}
              aria-pressed={theme === opt.id}
              title={`Theme: ${opt.label}`}
              onClick={() => {
                setTheme(opt.id);
                setOpen(false);
              }}
              className={`w-full flex items-center gap-gutter-sm px-gutter-sm py-1.5 rounded-sm text-label-md transition-colors duration-state-change cursor-pointer ${
                theme === opt.id ? 'bg-primary-container text-on-primary-container' : 'text-on-surface-variant hover:bg-surface-high hover:text-on-surface'
              }`}
            >
              <Icon name={opt.icon} className="w-4 h-4" />
              <span className="flex-1 text-left">{opt.label}</span>
              {theme === opt.id && <Icon name="check" className="w-3.5 h-3.5" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
