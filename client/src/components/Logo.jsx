/** WebConnect mark: chat bubble on an indigo-to-violet tile, plus the wordmark. */
const SIZES = {
  sm: { tile: 'w-7 h-7 rounded', icon: 16, text: 'text-title-md' },
  md: { tile: 'w-8 h-8 rounded', icon: 18, text: 'text-title-md' },
  lg: { tile: 'w-10 h-10 rounded-md', icon: 22, text: 'text-headline-lg' },
};

export function LogoMark({ size = 'md' }) {
  const s = SIZES[size] || SIZES.md;
  return (
    <div className={`${s.tile} shrink-0 bg-gradient-to-br from-primary to-secondary flex items-center justify-center shadow-lg shadow-primary/20`}>
      <svg width={s.icon} height={s.icon} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M4 7.5C4 5.567 5.567 4 7.5 4h9C18.433 4 20 5.567 20 7.5v6c0 1.933-1.567 3.5-3.5 3.5H10l-4.5 3.5V17H7.5C5.567 17 4 15.433 4 13.5v-6z"
          stroke="#FFFFFF"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <circle cx="9.5" cy="10.5" r="1.25" fill="#FFFFFF" />
        <circle cx="14.5" cy="10.5" r="1.25" fill="#FFFFFF" />
      </svg>
    </div>
  );
}

export default function Logo({ size = 'md', showText = true, className = '' }) {
  const s = SIZES[size] || SIZES.md;
  return (
    <div className={`inline-flex items-center gap-gutter-sm select-none ${className}`}>
      <LogoMark size={size} />
      {showText && <span className={`${s.text} font-semibold tracking-tight text-on-surface`}>WebConnect</span>}
    </div>
  );
}
