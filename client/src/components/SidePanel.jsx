import { useEffect } from 'react';
import Icon from './Icon';

/** 384px slide-out on the right (full-screen sheet on small screens). Escape closes it. */
export default function SidePanel({ title, icon, subtitle, onClose, children, footer }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <aside
      className="absolute inset-0 z-30 md:static md:z-auto w-full md:w-96 shrink-0 flex flex-col h-full bg-surface-low border-l border-outline-variant/60 shadow-2xl md:shadow-none animate-slide-in-right"
      aria-label={title}
    >
      <div className="h-14 shrink-0 px-gutter-lg flex items-center justify-between gap-gutter-sm border-b border-outline-variant/60">
        <div className="flex items-center gap-gutter-sm min-w-0">
          {icon && <Icon name={icon} className="w-[18px] h-[18px] text-brand-indigo" />}
          <div className="min-w-0">
            <h2 className="text-title-md text-on-surface truncate">{title}</h2>
            {subtitle && <p className="text-label-md text-on-surface-variant truncate">{subtitle}</p>}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={`Close ${title.toLowerCase()}`}
          title="Close"
          className="inline-flex items-center justify-center w-8 h-8 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-container cursor-pointer"
        >
          <Icon name="x" className="w-4 h-4" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto">{children}</div>
      {footer && <div className="shrink-0 p-gutter-md border-t border-outline-variant/60">{footer}</div>}
    </aside>
  );
}
