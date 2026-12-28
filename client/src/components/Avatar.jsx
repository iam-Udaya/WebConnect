/**
 * User avatar: the uploaded image, or initials on a colour picked from the name.
 *   user    { username, avatar? }
 *   size    'xs' | 'sm' | 'md' | 'lg' | 'xl'
 *   online  true | false | undefined (no presence dot)
 */
const SIZES = {
  xs: { box: 'w-5 h-5 text-[9px]', dot: 'w-2 h-2 border' },
  sm: { box: 'w-6 h-6 text-[10px]', dot: 'w-2 h-2 border' },
  md: { box: 'w-8 h-8 text-label-sm', dot: 'w-2.5 h-2.5 border-2' },
  lg: { box: 'w-9 h-9 text-label-sm', dot: 'w-3 h-3 border-2' },
  xl: { box: 'w-24 h-24 text-headline-lg', dot: 'w-4 h-4 border-2' },
};

const TINTS = [
  'bg-gradient-to-br from-primary to-secondary text-white',
  'bg-gradient-to-br from-brand-violet to-fuchsia-600 text-white',
  'bg-gradient-to-br from-sky-500 to-brand-indigo text-white',
  'bg-gradient-to-br from-emerald-500 to-teal-600 text-white',
  'bg-surface-high text-on-surface',
];

function initialsOf(name = '') {
  const parts = String(name).split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (parts[0] || '?').slice(0, 2).toUpperCase();
}

function tintOf(name = '') {
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TINTS[h % TINTS.length];
}

export default function Avatar({ user, size = 'md', online, className = '' }) {
  const s = SIZES[size] || SIZES.md;
  const name = user?.username || '';
  const face = user?.avatar ? (
    <img src={user.avatar} alt={name || 'Avatar'} className={`${s.box} rounded-full object-cover`} />
  ) : (
    <div className={`${s.box} rounded-full ${tintOf(name)} flex items-center justify-center font-semibold`} aria-hidden="true">
      {initialsOf(name)}
    </div>
  );

  return (
    <div className={`relative shrink-0 ${className}`}>
      {face}
      {online !== undefined && (
        <span
          className={`absolute -bottom-0.5 -right-0.5 ${s.dot} rounded-full border-surface ${online ? 'bg-online' : 'bg-outline'}`}
          aria-hidden="true"
        />
      )}
    </div>
  );
}
