/** "Just now", "5m ago", "3h ago", "Yesterday, 14:02", "Mar 4, 09:30". */
export function formatRelativeTime(dateInput, now = Date.now()) {
  const date = new Date(dateInput);
  if (Number.isNaN(date.getTime())) return '';
  const diffSec = Math.floor((now - date.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;

  const nowDate = new Date(now);
  if (date.toDateString() === nowDate.toDateString()) return `${Math.floor(diffMin / 60)}h ago`;

  const timePart = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const yesterday = new Date(nowDate);
  yesterday.setDate(nowDate.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday, ${timePart}`;
  return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${timePart}`;
}
