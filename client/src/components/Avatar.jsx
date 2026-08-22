/**
 * Reusable Avatar component.
 * Shows the user's uploaded avatar image, or falls back to a gradient circle with their initial.
 *
 * Props:
 *   user   — object with { username, avatar? }
 *   size   — 'xs' | 'sm' | 'md' | 'lg'  (default 'md')
 *   className — extra classes to merge
 */

const sizeMap = {
  xs: 'w-5 h-5 text-[9px]',
  sm: 'w-6 h-6 text-[10px]',
  md: 'w-8 h-8 text-sm',
  lg: 'w-20 h-20 text-3xl',
};

export default function Avatar({ user, size = 'md', className = '' }) {
  const sizeClasses = sizeMap[size] || sizeMap.md;
  const initial = user?.username?.[0]?.toUpperCase() || '?';

  if (user?.avatar) {
    return (
      <img
        src={user.avatar}
        alt={user.username || 'Avatar'}
        className={`${sizeClasses} rounded-full object-cover flex-shrink-0 ${className}`}
      />
    );
  }

  return (
    <div
      className={`${sizeClasses} rounded-full bg-gradient-to-tr from-indigo-600 to-sky-500 flex items-center justify-center text-white font-bold flex-shrink-0 shadow-md ${className}`}
    >
      {initial}
    </div>
  );
}
